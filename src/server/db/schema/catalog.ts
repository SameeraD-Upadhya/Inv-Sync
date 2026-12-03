import { sql } from "drizzle-orm";
import { bigint, check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    brand: text("brand"),
    description: text("description"),
    basePriceCents: integer("base_price_cents").notNull(),
    catalogVersion: bigint("catalog_version", { mode: "number" }).notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("products_base_price_non_neg", sql`${table.basePriceCents} >= 0`)]
);

export const variants = pgTable(
  "variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: text("sku").notNull().unique(),
    attributes: jsonb("attributes").$type<Record<string, string>>().notNull().default({}),
    priceCents: integer("price_cents").notNull(),
    priceVersion: bigint("price_version", { mode: "number" }).notNull().default(1),
  },
  (table) => [
    index("variants_product_idx").on(table.productId),
    check("variants_price_non_neg", sql`${table.priceCents} >= 0`),
  ]
);
