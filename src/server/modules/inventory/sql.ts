import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { stockMovements } from "@/server/db/schema";
import { appendOutbox } from "@/server/modules/outbox/append";

export interface StockTransitionRow {
  variant_id: string;
  on_hand: number;
  reserved: number;
  version: number;
}

/**
 * Atomically reserves `quantity` units if `on_hand - reserved >= quantity`.
 * Returns the updated row or null if insufficient stock / missing variant.
 */
export async function reserveStockTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance
  tx: NodePgDatabase<any>,
  variantId: string,
  quantity: number,
  reservationId: string
): Promise<StockTransitionRow | null> {
  const res = await tx.execute<{
    variant_id: string;
    on_hand: number;
    reserved: number;
    version: string;
  }>(sql`
    UPDATE inventory_levels
    SET reserved = reserved + ${quantity},
        version = version + 1,
        updated_at = now()
    WHERE variant_id = ${variantId}
      AND on_hand - reserved >= ${quantity}
    RETURNING variant_id, on_hand, reserved, version::text
  `);

  const row = res.rows[0];
  if (!row) return null;

  const version = Number(row.version);

  await tx.insert(stockMovements).values({
    variantId,
    kind: "RESERVE",
    deltaOnHand: 0,
    deltaReserved: quantity,
    resultingVersion: version,
    reservationId,
    reason: "reservation_hold",
  });

  await appendOutbox(tx, {
    eventType: "inventory.changed",
    aggregateType: "variant",
    aggregateId: variantId,
    aggregateVersion: version,
    payload: { onHand: row.on_hand, reserved: row.reserved, deltaReserved: quantity },
  });

  return {
    variant_id: row.variant_id,
    on_hand: row.on_hand,
    reserved: row.reserved,
    version,
  };
}

/**
 * Atomically releases `quantity` reserved units back to available stock.
 */
export async function releaseStockTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance
  tx: NodePgDatabase<any>,
  variantId: string,
  quantity: number,
  reservationId: string,
  kind: "RELEASE" | "EXPIRE"
): Promise<StockTransitionRow> {
  const res = await tx.execute<{
    variant_id: string;
    on_hand: number;
    reserved: number;
    version: string;
  }>(sql`
    UPDATE inventory_levels
    SET reserved = reserved - ${quantity},
        version = version + 1,
        updated_at = now()
    WHERE variant_id = ${variantId}
      AND reserved >= ${quantity}
    RETURNING variant_id, on_hand, reserved, version::text
  `);

  const row = res.rows[0];
  if (!row) {
    throw new Error(`Failed to release ${quantity} reserved units for variant ${variantId}`);
  }

  const version = Number(row.version);

  await tx.insert(stockMovements).values({
    variantId,
    kind,
    deltaOnHand: 0,
    deltaReserved: -quantity,
    resultingVersion: version,
    reservationId,
    reason: kind === "EXPIRE" ? "reservation_expired" : "reservation_released",
  });

  await appendOutbox(tx, {
    eventType: "inventory.changed",
    aggregateType: "variant",
    aggregateId: variantId,
    aggregateVersion: version,
    payload: { onHand: row.on_hand, reserved: row.reserved, deltaReserved: -quantity },
  });

  return {
    variant_id: row.variant_id,
    on_hand: row.on_hand,
    reserved: row.reserved,
    version,
  };
}

/**
 * Atomically commits `quantity` reserved units as sold (decrements both on_hand and reserved).
 */
export async function commitStockTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance
  tx: NodePgDatabase<any>,
  variantId: string,
  quantity: number,
  reservationId: string,
  orderId: string
): Promise<StockTransitionRow> {
  const res = await tx.execute<{
    variant_id: string;
    on_hand: number;
    reserved: number;
    version: string;
  }>(sql`
    UPDATE inventory_levels
    SET on_hand = on_hand - ${quantity},
        reserved = reserved - ${quantity},
        version = version + 1,
        updated_at = now()
    WHERE variant_id = ${variantId}
      AND reserved >= ${quantity}
      AND on_hand >= ${quantity}
    RETURNING variant_id, on_hand, reserved, version::text
  `);

  const row = res.rows[0];
  if (!row) {
    throw new Error(`Failed to commit ${quantity} units for variant ${variantId}`);
  }

  const version = Number(row.version);

  await tx.insert(stockMovements).values({
    variantId,
    kind: "COMMIT",
    deltaOnHand: -quantity,
    deltaReserved: -quantity,
    resultingVersion: version,
    reservationId,
    orderId,
    reason: "order_paid",
  });

  await appendOutbox(tx, {
    eventType: "inventory.changed",
    aggregateType: "variant",
    aggregateId: variantId,
    aggregateVersion: version,
    payload: {
      onHand: row.on_hand,
      reserved: row.reserved,
      deltaOnHand: -quantity,
      deltaReserved: -quantity,
    },
  });

  return {
    variant_id: row.variant_id,
    on_hand: row.on_hand,
    reserved: row.reserved,
    version,
  };
}
