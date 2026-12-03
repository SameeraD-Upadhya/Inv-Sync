import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export interface InvariantViolation {
  invariant: "I1" | "I2" | "I3" | "I5";
  description: string;
  count: number;
}

/**
 * Verifies database invariants I1, I2, I3, and I5 against authoritative PostgreSQL tables.
 * Throws an Error if any invariant is violated.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance across callers
export async function assertInvariants(db: NodePgDatabase<any>): Promise<void> {
  const violations: InvariantViolation[] = [];

  // I1: 0 <= reserved <= on_hand
  const i1 = await db.execute<{ cnt: string }>(sql`
    SELECT COUNT(*)::text AS cnt
    FROM inventory_levels
    WHERE on_hand < 0 OR reserved < 0 OR reserved > on_hand
  `);
  const i1Count = Number(i1.rows[0]?.cnt ?? 0);
  if (i1Count > 0) {
    violations.push({
      invariant: "I1",
      description: "inventory_levels has rows violating 0 <= reserved <= on_hand",
      count: i1Count,
    });
  }

  // I2: reserved = SUM(HELD qty) per variant
  const i2 = await db.execute<{ cnt: string }>(sql`
    SELECT COUNT(*)::text AS cnt
    FROM inventory_levels il
    LEFT JOIN (
      SELECT variant_id, COALESCE(SUM(quantity), 0)::int AS held_qty
      FROM reservations
      WHERE status = 'HELD'
      GROUP BY variant_id
    ) r ON r.variant_id = il.variant_id
    WHERE il.reserved <> COALESCE(r.held_qty, 0)
  `);
  const i2Count = Number(i2.rows[0]?.cnt ?? 0);
  if (i2Count > 0) {
    violations.push({
      invariant: "I2",
      description: "inventory_levels.reserved does not match SUM(HELD quantity)",
      count: i2Count,
    });
  }

  // I3: ledger sum of delta_on_hand reproduces on_hand
  const i3 = await db.execute<{ cnt: string }>(sql`
    SELECT COUNT(*)::text AS cnt
    FROM inventory_levels il
    LEFT JOIN (
      SELECT variant_id, COALESCE(SUM(delta_on_hand), 0)::int AS ledger_on_hand
      FROM stock_movements
      GROUP BY variant_id
    ) sm ON sm.variant_id = il.variant_id
    WHERE il.on_hand <> COALESCE(sm.ledger_on_hand, 0)
  `);
  const i3Count = Number(i3.rows[0]?.cnt ?? 0);
  if (i3Count > 0) {
    violations.push({
      invariant: "I3",
      description: "inventory_levels.on_hand does not match SUM(stock_movements.delta_on_hand)",
      count: i3Count,
    });
  }

  // I5: search_documents.source_version never exceeds inventory_levels.version
  const i5 = await db.execute<{ cnt: string }>(sql`
    SELECT COUNT(*)::text AS cnt
    FROM search_documents sd
    JOIN inventory_levels il ON il.variant_id = sd.variant_id
    WHERE sd.source_version > il.version
  `);
  const i5Count = Number(i5.rows[0]?.cnt ?? 0);
  if (i5Count > 0) {
    violations.push({
      invariant: "I5",
      description: "search_documents.source_version exceeds inventory_levels.version",
      count: i5Count,
    });
  }

  if (violations.length > 0) {
    const summary = violations.map((v) => `${v.invariant}(${v.count}): ${v.description}`).join("; ");
    throw new Error(`Invariant violation(s) detected: ${summary}`);
  }
}
