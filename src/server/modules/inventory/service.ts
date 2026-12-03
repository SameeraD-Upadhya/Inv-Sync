import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { inventoryLevels, stockMovements } from "@/server/db/schema";
import { appendOutbox } from "@/server/modules/outbox/append";
import { ConflictError, NotFoundError, ValidationError } from "@/server/shared/errors";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  hashRequestBody,
} from "@/server/shared/idempotency";

export interface AdjustStockInput {
  variantId: string;
  delta: number;
  reason?: string;
  idempotencyKey?: string;
}

export interface AdjustStockResult {
  variantId: string;
  onHand: number;
  reserved: number;
  version: number;
  replayed?: boolean;
}

export async function adjustStock(input: AdjustStockInput): Promise<AdjustStockResult> {
  if (!Number.isInteger(input.delta) || input.delta === 0) {
    throw new ValidationError("delta must be a non-zero integer");
  }

  const db = getDb();
  const scope = `inventory:adjust:${input.variantId}`;
  const reqHash = hashRequestBody({ delta: input.delta, reason: input.reason ?? null });

  return db.transaction(async (tx) => {
    if (input.idempotencyKey) {
      const claim = await claimIdempotencyKey(tx, scope, input.idempotencyKey, reqHash);
      if (claim.kind === "replay") {
        return { ...(claim.body as AdjustStockResult), replayed: true };
      }
      if (claim.kind === "in_progress") {
        throw new ConflictError("IDEMPOTENCY_IN_PROGRESS", "Request is currently in progress.");
      }
    }

    const updated = await tx.execute<{
      variant_id: string;
      on_hand: number;
      reserved: number;
      version: string;
    }>(sql`
      UPDATE inventory_levels
      SET on_hand = on_hand + ${input.delta},
          version = version + 1,
          updated_at = now()
      WHERE variant_id = ${input.variantId}
        AND on_hand + ${input.delta} >= reserved
      RETURNING variant_id, on_hand, reserved, version::text
    `);

    const row = updated.rows[0];
    if (!row) {
      const existing = await tx
        .select({ variantId: inventoryLevels.variantId })
        .from(inventoryLevels)
        .where(eq(inventoryLevels.variantId, input.variantId))
        .limit(1);

      if (existing.length === 0) {
        throw new NotFoundError(`Inventory for variant ${input.variantId} not found`);
      }
      throw new ConflictError(
        "INSUFFICIENT_STOCK",
        `Cannot adjust stock by ${input.delta}: would violate reserved >= on_hand >= 0`
      );
    }

    const version = Number(row.version);
    const kind = input.delta > 0 ? "RESTOCK" : "ADJUST";

    await tx.insert(stockMovements).values({
      variantId: input.variantId,
      kind,
      deltaOnHand: input.delta,
      deltaReserved: 0,
      resultingVersion: version,
      reason: input.reason ?? null,
    });

    await appendOutbox(tx, {
      eventType: "inventory.changed",
      aggregateType: "variant",
      aggregateId: input.variantId,
      aggregateVersion: version,
      payload: {
        onHand: row.on_hand,
        reserved: row.reserved,
        delta: input.delta,
      },
    });

    const result: AdjustStockResult = {
      variantId: row.variant_id,
      onHand: row.on_hand,
      reserved: row.reserved,
      version,
    };

    if (input.idempotencyKey) {
      await completeIdempotencyKey(tx, scope, input.idempotencyKey, 200, result);
    }

    return result;
  });
}

export interface BulkAdjustItem {
  variantId: string;
  delta: number;
}

export interface BulkAdjustResult {
  updatedCount: number;
  statementCount: number;
  failedVariants: { variantId: string; error: string }[];
}

/**
 * Bulk adjust up to 5,000 variants in chunks of <= 500.
 * Duplicate variantIds are merged by summing their deltas.
 * Sorted by variantId to prevent deadlocks across concurrent bulk operations.
 */
export async function bulkAdjust(
  items: BulkAdjustItem[],
  reason = "bulk_adjust"
): Promise<BulkAdjustResult> {
  if (items.length === 0) {
    return { updatedCount: 0, statementCount: 0, failedVariants: [] };
  }
  if (items.length > 5000) {
    throw new ValidationError("Bulk adjust is capped at 5,000 items");
  }

  // Merge duplicate variantIds by summing deltas
  const merged = new Map<string, number>();
  for (const item of items) {
    merged.set(item.variantId, (merged.get(item.variantId) ?? 0) + item.delta);
  }

  const sorted = Array.from(merged.entries())
    .filter(([, delta]) => delta !== 0)
    .sort(([a], [b]) => a.localeCompare(b));

  const CHUNK_SIZE = 500;
  const db = getDb();
  let updatedCount = 0;
  let statementCount = 0;
  const failedVariants: { variantId: string; error: string }[] = [];

  for (let i = 0; i < sorted.length; i += CHUNK_SIZE) {
    const chunk = sorted.slice(i, i + CHUNK_SIZE);
    const payloadJson = JSON.stringify(
      chunk.map(([variant_id, delta]) => ({ variant_id, delta }))
    );

    try {
      const chunkUpdated = await db.transaction(async (tx) => {
        // Statement 1: Set-based UPDATE via jsonb_to_recordset (parameterised)
        const res = await tx.execute<{
          variant_id: string;
          on_hand: number;
          reserved: number;
          version: string;
          delta: number;
        }>(sql`
          WITH input_rows AS (
            SELECT * FROM jsonb_to_recordset(${payloadJson}::jsonb) AS t(variant_id uuid, delta int)
          )
          UPDATE inventory_levels il
          SET on_hand = il.on_hand + ir.delta,
              version = il.version + 1,
              updated_at = now()
          FROM input_rows ir
          WHERE il.variant_id = ir.variant_id
            AND il.on_hand + ir.delta >= il.reserved
          RETURNING il.variant_id, il.on_hand, il.reserved, il.version::text, ir.delta
        `);
        statementCount += 1;

        if (res.rows.length !== chunk.length) {
          throw new ConflictError(
            "BULK_PARTIAL_FAILURE",
            `Chunk ${i / CHUNK_SIZE + 1}: expected ${chunk.length} updates, got ${res.rows.length}`
          );
        }

        // Statement 2: Set-based INSERT into stock_movements
        const movValues = res.rows.map((r) => ({
          variantId: r.variant_id,
          kind: r.delta > 0 ? "RESTOCK" : "ADJUST",
          deltaOnHand: r.delta,
          deltaReserved: 0,
          resultingVersion: Number(r.version),
          reason,
        }));
        await tx.insert(stockMovements).values(movValues);
        statementCount += 1;

        // Statement 3: Set-based INSERT into outbox_events
        for (const r of res.rows) {
          await appendOutbox(tx, {
            eventType: "inventory.changed",
            aggregateType: "variant",
            aggregateId: r.variant_id,
            aggregateVersion: Number(r.version),
            payload: { onHand: r.on_hand, reserved: r.reserved, delta: r.delta },
          });
        }
        statementCount += 1;

        return res.rows.length;
      });
      updatedCount += chunkUpdated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown chunk error";
      for (const [variantId] of chunk) {
        failedVariants.push({ variantId, error: msg });
      }
    }
  }

  return { updatedCount, statementCount, failedVariants };
}

export async function getInventory(variantId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(inventoryLevels)
    .where(eq(inventoryLevels.variantId, variantId))
    .limit(1);
  if (!row) {
    throw new NotFoundError(`Inventory for variant ${variantId} not found`);
  }
  return row;
}

export async function listMovements(variantId: string, limit = 50) {
  const db = getDb();
  return db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.variantId, variantId))
    .orderBy(desc(stockMovements.id))
    .limit(limit);
}
