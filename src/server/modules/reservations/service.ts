import { randomUUID } from "crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { inventoryLevels, reservations } from "@/server/db/schema";
import { releaseStockTx, reserveStockTx } from "@/server/modules/inventory/sql";
import { type Clock, systemClock } from "@/server/shared/clock";
import { getConfig } from "@/server/shared/config";
import { ConflictError, NotFoundError, ValidationError } from "@/server/shared/errors";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  hashRequestBody,
} from "@/server/shared/idempotency";
import { logger } from "@/server/shared/logger";

export type ReservationStatus = "HELD" | "CONFIRMED" | "RELEASED" | "EXPIRED";

export interface ReserveInput {
  variantId: string;
  buyerId: string;
  quantity: number;
  idempotencyKey?: string;
  clock?: Clock;
  ttlSeconds?: number;
}

export interface ReserveResult {
  id: string;
  variantId: string;
  buyerId: string;
  quantity: number;
  status: ReservationStatus;
  expiresAt: string;
  replayed?: boolean;
}

async function withDeadlockRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "40P01") {
      const jitterMs = 5 + Math.floor(Math.random() * 20);
      logger.warn("Deadlock (40P01) detected; retrying once", { jitterMs });
      await new Promise((r) => setTimeout(r, jitterMs));
      return await fn();
    }
    throw err;
  }
}

export async function reserve(input: ReserveInput): Promise<ReserveResult> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 10) {
    throw new ValidationError("quantity must be an integer between 1 and 10");
  }

  const config = getConfig();
  const clock = input.clock ?? systemClock;
  const ttlSeconds = input.ttlSeconds ?? config.RESERVATION_TTL_SECONDS;
  const db = getDb();
  const scope = `reservations:create:${input.variantId}:${input.buyerId}`;
  const reqHash = hashRequestBody({
    variantId: input.variantId,
    buyerId: input.buyerId,
    quantity: input.quantity,
  });

  const outcome = await withDeadlockRetry(() =>
    db.transaction(async (tx): Promise<{ ok: true; data: ReserveResult } | { ok: false; code: string; message: string }> => {
      if (input.idempotencyKey) {
        const claim = await claimIdempotencyKey(tx, scope, input.idempotencyKey, reqHash);
        if (claim.kind === "replay") {
          if (claim.status === 409) {
            return { ok: false, code: "OUT_OF_STOCK", message: "Insufficient stock (idempotent replay)" };
          }
          return { ok: true, data: { ...(claim.body as ReserveResult), replayed: true } };
        }
        if (claim.kind === "in_progress") {
          throw new ConflictError("IDEMPOTENCY_IN_PROGRESS", "Request is currently in progress.");
        }
      }

      const reservationId = randomUUID();
      const stockRow = await reserveStockTx(tx, input.variantId, input.quantity, reservationId);

      if (!stockRow) {
        const existing = await tx
          .select({ variantId: inventoryLevels.variantId })
          .from(inventoryLevels)
          .where(eq(inventoryLevels.variantId, input.variantId))
          .limit(1);

        if (existing.length === 0) {
          throw new NotFoundError(`Inventory for variant ${input.variantId} not found`);
        }

        if (input.idempotencyKey) {
          await completeIdempotencyKey(tx, scope, input.idempotencyKey, 409, {
            error: { code: "OUT_OF_STOCK", message: "Insufficient available stock" },
          });
        }
        return { ok: false, code: "OUT_OF_STOCK", message: "Insufficient available stock" };
      }

      const expiresAt = new Date(clock.now().getTime() + ttlSeconds * 1000);
      await tx.insert(reservations).values({
        id: reservationId,
        variantId: input.variantId,
        buyerId: input.buyerId,
        quantity: input.quantity,
        status: "HELD",
        expiresAt,
      });

      const result: ReserveResult = {
        id: reservationId,
        variantId: input.variantId,
        buyerId: input.buyerId,
        quantity: input.quantity,
        status: "HELD",
        expiresAt: expiresAt.toISOString(),
      };

      if (input.idempotencyKey) {
        await completeIdempotencyKey(tx, scope, input.idempotencyKey, 201, result);
      }

      return { ok: true, data: result };
    })
  );

  if (!outcome.ok) {
    throw new ConflictError(outcome.code, outcome.message);
  }
  return outcome.data;
}

/**
 * CAS state-machine transition from HELD to RELEASED.
 */
export async function releaseReservation(reservationId: string, clock: Clock = systemClock) {
  const db = getDb();
  return withDeadlockRetry(() =>
    db.transaction(async (tx) => {
      const now = clock.now();
      const updated = await tx
        .update(reservations)
        .set({ status: "RELEASED", resolvedAt: now })
        .where(and(eq(reservations.id, reservationId), eq(reservations.status, "HELD")))
        .returning();

      const row = updated[0];
      if (!row) {
        const [existing] = await tx
          .select()
          .from(reservations)
          .where(eq(reservations.id, reservationId))
          .limit(1);
        if (!existing) {
          throw new NotFoundError(`Reservation ${reservationId} not found`);
        }
        throw new ConflictError(
          "RESERVATION_NOT_HELD",
          `Reservation is already in terminal state ${existing.status}`
        );
      }

      await releaseStockTx(tx, row.variantId, row.quantity, row.id, "RELEASE");
      return row;
    })
  );
}

/**
 * Expires due HELD reservations using FOR UPDATE SKIP LOCKED.
 * Lock order: reservation -> inventory.
 */
export async function expireDueReservations(limit = 100, clock: Clock = systemClock) {
  const db = getDb();
  const now = clock.now();

  return withDeadlockRetry(() =>
    db.transaction(async (tx) => {
      const due = await tx.execute<{
        id: string;
        variant_id: string;
        quantity: number;
      }>(sql`
        SELECT id, variant_id, quantity
        FROM reservations
        WHERE status = 'HELD' AND expires_at <= ${now}
        ORDER BY expires_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      `);

      if (due.rows.length === 0) {
        return { expiredCount: 0 };
      }

      for (const r of due.rows) {
        await tx
          .update(reservations)
          .set({ status: "EXPIRED", resolvedAt: now })
          .where(eq(reservations.id, r.id));

        await releaseStockTx(tx, r.variant_id, r.quantity, r.id, "EXPIRE");
      }

      return { expiredCount: due.rows.length };
    })
  );
}

export async function getReservation(reservationId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(reservations)
    .where(eq(reservations.id, reservationId))
    .limit(1);
  if (!row) {
    throw new NotFoundError(`Reservation ${reservationId} not found`);
  }
  return row;
}

export async function listReservations(limit = 50) {
  const db = getDb();
  return db.select().from(reservations).orderBy(desc(reservations.createdAt)).limit(limit);
}
