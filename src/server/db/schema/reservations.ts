import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { variants } from "./catalog";

export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => variants.id),
    buyerId: text("buyer_id").notNull(),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    check("reservations_qty_pos", sql`${table.quantity} > 0`),
    check(
      "reservations_status_check",
      sql`${table.status} IN ('HELD','CONFIRMED','RELEASED','EXPIRED')`
    ),
    index("reservations_expiry_idx")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'HELD'`),
    index("reservations_variant_status_idx").on(table.variantId, table.status),
  ]
);
