import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { searchIndex, type SearchDocumentInput } from "@/server/modules/search/adapter";

async function fetchCurrentDocuments(variantIds: string[]): Promise<SearchDocumentInput[]> {
  if (variantIds.length === 0) return [];
  const db = getDb();
  const idsJson = JSON.stringify(variantIds);

  const res = await db.execute<{
    variant_id: string;
    product_id: string;
    sku: string;
    title: string;
    brand: string | null;
    attributes: Record<string, string>;
    catalog_version: string;
    on_hand: number;
    reserved: number;
    price_cents: number;
    version: string;
  }>(sql`
    SELECT
      v.id AS variant_id,
      v.product_id,
      v.sku,
      p.title,
      p.brand,
      v.attributes,
      p.catalog_version::text,
      il.on_hand,
      il.reserved,
      v.price_cents,
      il.version::text
    FROM variants v
    JOIN products p ON p.id = v.product_id
    JOIN inventory_levels il ON il.variant_id = v.id
    WHERE v.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${idsJson}::jsonb))
  `);

  return res.rows.map((r) => {
    const salable = Math.max(0, r.on_hand - r.reserved);
    return {
      variantId: r.variant_id,
      productId: r.product_id,
      sku: r.sku,
      title: r.title,
      brand: r.brand,
      attributes: r.attributes ?? {},
      catalogVersion: Number(r.catalog_version),
      salable,
      inStock: salable > 0,
      priceCents: r.price_cents,
      sourceVersion: Number(r.version),
    };
  });
}

/**
 * Syncs a batch of variantIds using state-transfer from authoritative tables.
 * If a batch fails, splits in half to isolate any poison variant.
 */
export async function syncVariantsBatch(
  variantIds: string[]
): Promise<{ upserted: number; staleIgnored: number; failedIds: string[] }> {
  if (variantIds.length === 0) return { upserted: 0, staleIgnored: 0, failedIds: [] };

  try {
    const docs = await fetchCurrentDocuments(variantIds);
    if (docs.length === 0) {
      // Variant(s) deleted before job ran -> permanent no-op
      return { upserted: 0, staleIgnored: 0, failedIds: [] };
    }
    const res = await searchIndex.upsertBatch(docs);
    return { ...res, failedIds: [] };
  } catch {
    if (variantIds.length === 1) {
      return { upserted: 0, staleIgnored: 0, failedIds: variantIds };
    }
    const mid = Math.floor(variantIds.length / 2);
    const left = await syncVariantsBatch(variantIds.slice(0, mid));
    const right = await syncVariantsBatch(variantIds.slice(mid));
    return {
      upserted: left.upserted + right.upserted,
      staleIgnored: left.staleIgnored + right.staleIgnored,
      failedIds: [...left.failedIds, ...right.failedIds],
    };
  }
}

export async function syncVariantById(variantId: string) {
  return syncVariantsBatch([variantId]);
}

/**
 * Fans out a product update across all its variants in pages of <= 500.
 */
export async function syncProductFanOut(productId: string, pageSize = 500) {
  const db = getDb();
  let lastId: string | null = null;
  let totalUpserted = 0;

  while (true) {
    const res: { rows: { id: string }[] } = await db.execute<{ id: string }>(sql`
      SELECT id
      FROM variants
      WHERE product_id = ${productId}
        ${lastId ? sql`AND id > ${lastId}::uuid` : sql``}
      ORDER BY id ASC
      LIMIT ${pageSize}
    `);

    if (res.rows.length === 0) break;
    const ids: string[] = res.rows.map((r) => r.id);
    lastId = ids[ids.length - 1] ?? null;
    const batchRes = await syncVariantsBatch(ids);
    totalUpserted += batchRes.upserted;

    if (res.rows.length < pageSize) break;
  }

  return { totalUpserted };
}

/**
 * Full reindex of all variants into search_documents in pages of 500.
 */
export async function rebuildAllProjections(pageSize = 500) {
  const db = getDb();
  let lastId: string | null = null;
  let totalUpserted = 0;
  let statementCount = 0;

  while (true) {
    const res: { rows: { id: string }[] } = await db.execute<{ id: string }>(sql`
      SELECT id
      FROM variants
      ${lastId ? sql`WHERE id > ${lastId}::uuid` : sql``}
      ORDER BY id ASC
      LIMIT ${pageSize}
    `);
    statementCount += 1;

    if (res.rows.length === 0) break;
    const ids: string[] = res.rows.map((r) => r.id);
    lastId = ids[ids.length - 1] ?? null;

    const batchRes = await syncVariantsBatch(ids);
    statementCount += 2; // fetchCurrentDocuments + upsertBatch
    totalUpserted += batchRes.upserted;

    if (res.rows.length < pageSize) break;
  }

  return { totalUpserted, statementCount };
}
