import { sql } from "drizzle-orm";
import { bigint, bigserial, check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { variants } from "./catalog";

export const inventoryLevels = pgTable(
  "inventory_levels",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => variants.id, { onDelete: "cascade" }),
    onHand: integer("on_hand").notNull(),
    reserved: integer("reserved").notNull().default(0),
    version: bigint("version", { mode: "number" }).notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("inventory_on_hand_non_neg", sql`${table.onHand} >= 0`),
    check("inventory_reserved_non_neg", sql`${table.reserved} >= 0`),
    check("reserved_le_on_hand", sql`${table.reserved} <= ${table.onHand}`),
  ]
);

export const stockMovements = pgTable(
  "stock_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    kind: text("kind").notNull(),
    deltaOnHand: integer("delta_on_hand").notNull().default(0),
    deltaReserved: integer("delta_reserved").notNull().default(0),
    resultingVersion: bigint("resulting_version", { mode: "number" }).notNull(),
    reservationId: uuid("reservation_id"),
    orderId: uuid("order_id"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("stock_movements_variant_idx").on(table.variantId, table.id),
    check(
      "stock_movements_kind_check",
      sql`${table.kind} IN ('INITIAL','ADJUST','RESTOCK','RESERVE','RELEASE','EXPIRE','COMMIT')`
    ),
  ]
);
