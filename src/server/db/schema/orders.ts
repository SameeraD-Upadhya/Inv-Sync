import { sql } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { reservations } from "./reservations";

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reservationId: uuid("reservation_id")
      .notNull()
      .unique()
      .references(() => reservations.id),
    status: text("status").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "orders_status_check",
      sql`${table.status} IN ('CREATED','PAYMENT_PENDING','PAID','PAYMENT_FAILED','REFUND_REQUIRED','REFUNDED','CANCELLED','EXPIRED')`
    ),
  ]
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    outcome: text("outcome").notNull(),
    simulatedLatencyMs: integer("simulated_latency_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "payments_outcome_check",
      sql`${table.outcome} IN ('SUCCESS','FAILURE','TIMEOUT','REFUND')`
    ),
  ]
);
