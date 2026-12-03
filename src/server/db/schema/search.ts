import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { variants } from "./catalog";

export const searchDocuments = pgTable(
  "search_documents",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => variants.id, { onDelete: "cascade" }),
    productId: uuid("product_id").notNull(),
    sku: text("sku").notNull(),
    title: text("title").notNull(),
    brand: text("brand"),
    attributes: jsonb("attributes").$type<Record<string, string>>().notNull().default({}),
    // Note: `search_vector` (GENERATED ALWAYS AS ... STORED tsvector) and `search_documents_fts_idx` (GIN)
    // are added via custom SQL migration in drizzle/0001_search_fts.sql.
    catalogVersion: bigint("catalog_version", { mode: "number" }).notNull(),
    salable: integer("salable").notNull(),
    inStock: boolean("in_stock").notNull(),
    priceCents: integer("price_cents").notNull(),
    sourceVersion: bigint("source_version", { mode: "number" }).notNull(),
    indexedAt: timestamp("indexed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("search_documents_stock_idx").on(table.inStock, table.priceCents)]
);
