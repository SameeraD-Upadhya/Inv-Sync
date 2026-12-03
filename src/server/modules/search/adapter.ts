import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";

export interface SearchDocumentInput {
  variantId: string;
  productId: string;
  sku: string;
  title: string;
  brand: string | null;
  attributes: Record<string, string>;
  catalogVersion: number;
  salable: number;
  inStock: boolean;
  priceCents: number;
  sourceVersion: number;
}

export interface VolatileFacetUpdate {
  variantId: string;
  salable: number;
  inStock: boolean;
  priceCents: number;
  sourceVersion: number;
}

export interface SearchQueryInput {
  q?: string;
  inStock?: boolean;
  minPriceCents?: number;
  maxPriceCents?: number;
  limit?: number;
  cursor?: string;
}

export interface SearchQueryRow {
  variantId: string;
  productId: string;
  sku: string;
  title: string;
  brand: string | null;
  attributes: Record<string, string>;
  salable: number;
  inStock: boolean;
  priceCents: number;
  sourceVersion: number;
  rank: number;
}

export interface SearchIndex {
  upsertBatch(docs: SearchDocumentInput[]): Promise<{ upserted: number; staleIgnored: number }>;
  applyVolatileBatch(updates: VolatileFacetUpdate[]): Promise<{ updated: number; staleIgnored: number }>;
  query(input: SearchQueryInput): Promise<{ items: SearchQueryRow[]; nextCursor: string | null }>;
  delete(variantIds: string[]): Promise<number>;
  stats(): Promise<{ totalDocuments: number; inStockDocuments: number }>;
}

export class PostgresSearchIndex implements SearchIndex {
  async upsertBatch(docs: SearchDocumentInput[]): Promise<{ upserted: number; staleIgnored: number }> {
    if (docs.length === 0) return { upserted: 0, staleIgnored: 0 };
    const db = getDb();
    const payloadJson = JSON.stringify(docs);

    const res = await db.execute<{ variant_id: string }>(sql`
      INSERT INTO search_documents (
        variant_id, product_id, sku, title, brand, attributes,
        catalog_version, salable, in_stock, price_cents, source_version, indexed_at
      )
      SELECT
        r."variantId", r."productId", r."sku", r."title", r."brand", r."attributes",
        r."catalogVersion", r."salable", r."inStock", r."priceCents", r."sourceVersion", now()
      FROM jsonb_to_recordset(${payloadJson}::jsonb) AS r(
        "variantId" uuid,
        "productId" uuid,
        "sku" text,
        "title" text,
        "brand" text,
        "attributes" jsonb,
        "catalogVersion" bigint,
        "salable" int,
        "inStock" boolean,
        "priceCents" int,
        "sourceVersion" bigint
      )
      ON CONFLICT (variant_id) DO UPDATE SET
        product_id = EXCLUDED.product_id,
        sku = EXCLUDED.sku,
        title = EXCLUDED.title,
        brand = EXCLUDED.brand,
        attributes = EXCLUDED.attributes,
        catalog_version = EXCLUDED.catalog_version,
        salable = EXCLUDED.salable,
        in_stock = EXCLUDED.in_stock,
        price_cents = EXCLUDED.price_cents,
        source_version = EXCLUDED.source_version,
        indexed_at = now()
      WHERE search_documents.source_version < EXCLUDED.source_version
         OR search_documents.catalog_version < EXCLUDED.catalog_version
      RETURNING variant_id
    `);

    return {
      upserted: res.rows.length,
      staleIgnored: docs.length - res.rows.length,
    };
  }

  /**
   * Updates only volatile facets (salable, in_stock, price_cents, source_version)
   * without touching stable columns (title, brand, sku) or regenerating search_vector.
   */
  async applyVolatileBatch(
    updates: VolatileFacetUpdate[]
  ): Promise<{ updated: number; staleIgnored: number }> {
    if (updates.length === 0) return { updated: 0, staleIgnored: 0 };
    const db = getDb();
    const payloadJson = JSON.stringify(updates);

    const res = await db.execute<{ variant_id: string }>(sql`
      UPDATE search_documents sd
      SET salable = r."salable",
          in_stock = r."inStock",
          price_cents = r."priceCents",
          source_version = r."sourceVersion",
          indexed_at = now()
      FROM jsonb_to_recordset(${payloadJson}::jsonb) AS r(
        "variantId" uuid,
        "salable" int,
        "inStock" boolean,
        "priceCents" int,
        "sourceVersion" bigint
      )
      WHERE sd.variant_id = r."variantId"
        AND sd.source_version < r."sourceVersion"
      RETURNING sd.variant_id
    `);

    return {
      updated: res.rows.length,
      staleIgnored: updates.length - res.rows.length,
    };
  }

  async query(input: SearchQueryInput): Promise<{ items: SearchQueryRow[]; nextCursor: string | null }> {
    const db = getDb();
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
    const q = input.q?.trim() ?? "";

    const res = await db.execute<{
      variant_id: string;
      product_id: string;
      sku: string;
      title: string;
      brand: string | null;
      attributes: Record<string, string>;
      salable: number;
      in_stock: boolean;
      price_cents: number;
      source_version: string;
      rank: number;
    }>(sql`
      SELECT
        variant_id, product_id, sku, title, brand, attributes,
        salable, in_stock, price_cents, source_version::text,
        ${q ? sql`ts_rank(search_vector, websearch_to_tsquery('simple', ${q}))` : sql`1.0::real`} AS rank
      FROM search_documents
      WHERE 1 = 1
        ${q ? sql`AND search_vector @@ websearch_to_tsquery('simple', ${q})` : sql``}
        ${input.inStock !== undefined ? sql`AND in_stock = ${input.inStock}` : sql``}
        ${input.minPriceCents !== undefined ? sql`AND price_cents >= ${input.minPriceCents}` : sql``}
        ${input.maxPriceCents !== undefined ? sql`AND price_cents <= ${input.maxPriceCents}` : sql``}
        ${input.cursor ? sql`AND variant_id > ${input.cursor}::uuid` : sql``}
      ORDER BY rank DESC, variant_id ASC
      LIMIT ${limit + 1}
    `);

    const hasMore = res.rows.length > limit;
    const slice = hasMore ? res.rows.slice(0, limit) : res.rows;
    const nextCursor = hasMore ? (slice[slice.length - 1]?.variant_id ?? null) : null;

    return {
      items: slice.map((r) => ({
        variantId: r.variant_id,
        productId: r.product_id,
        sku: r.sku,
        title: r.title,
        brand: r.brand,
        attributes: r.attributes,
        salable: r.salable,
        inStock: r.in_stock,
        priceCents: r.price_cents,
        sourceVersion: Number(r.source_version),
        rank: Number(r.rank),
      })),
      nextCursor,
    };
  }

  async delete(variantIds: string[]): Promise<number> {
    if (variantIds.length === 0) return 0;
    const db = getDb();
    const idsJson = JSON.stringify(variantIds);
    const res = await db.execute<{ variant_id: string }>(sql`
      DELETE FROM search_documents
      WHERE variant_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${idsJson}::jsonb))
      RETURNING variant_id
    `);
    return res.rows.length;
  }

  async stats(): Promise<{ totalDocuments: number; inStockDocuments: number }> {
    const db = getDb();
    const res = await db.execute<{ total: string; in_stock: string }>(sql`
      SELECT
        COUNT(*)::text AS total,
        COUNT(*) FILTER (WHERE in_stock = true)::text AS in_stock
      FROM search_documents
    `);
    return {
      totalDocuments: Number(res.rows[0]?.total ?? 0),
      inStockDocuments: Number(res.rows[0]?.in_stock ?? 0),
    };
  }
}

export const searchIndex = new PostgresSearchIndex();
