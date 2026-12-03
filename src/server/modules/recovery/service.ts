import { createHash } from "crypto";
import { desc, sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { reconciliationRuns } from "@/server/db/schema";
import { assertInvariants } from "@/server/modules/inventory";
import { reclaimExpiredLeases } from "@/server/modules/queue";
import { rebuildAllProjections, syncVariantsBatch } from "@/server/modules/search";

export async function reclaimLeases() {
  const reclaimedCount = await reclaimExpiredLeases();
  return { reclaimedCount };
}

export interface ReconcileOptions {
  dryRun?: boolean;
  repair?: boolean;
  limit?: number;
}

export interface ReconcileResult {
  runId: number;
  scanned: number;
  drifted: number;
  repaired: number;
  invariantViolations: number;
  driftedVariantIds: string[];
}

/**
 * Compares authoritative inventory/catalog truth against search_documents using keyset pagination.
 * Repairs drift by re-running syncVariantsBatch (never hand-writing projection data).
 * Reports invariant violations without auto-fixing them.
 */
export async function reconcile(options: ReconcileOptions = {}): Promise<ReconcileResult> {
  const dryRun = options.dryRun ?? false;
  const repair = !dryRun && (options.repair ?? true);
  const maxScan = options.limit ?? 5000;
  const pageSize = 500;
  const db = getDb();

  const [runRow] = await db
    .insert(reconciliationRuns)
    .values({
      scanned: 0,
      drifted: 0,
      repaired: 0,
      invariantViolations: 0,
      details: { dryRun, repair },
    })
    .returning({ id: reconciliationRuns.id });

  let lastId: string | null = null;
  let scanned = 0;
  let drifted = 0;
  let repaired = 0;
  const driftedVariantIds: string[] = [];

  while (scanned < maxScan) {
    const batchLimit = Math.min(pageSize, maxScan - scanned);
    const res: {
      rows: {
        variant_id: string;
        salable: number;
        version: string;
        sd_salable: number | null;
        sd_version: string | null;
      }[];
    } = await db.execute(sql`
      SELECT
        il.variant_id,
        GREATEST(0, il.on_hand - il.reserved) AS salable,
        il.version::text,
        sd.salable AS sd_salable,
        sd.source_version::text AS sd_version
      FROM inventory_levels il
      LEFT JOIN search_documents sd ON sd.variant_id = il.variant_id
      ${lastId ? sql`WHERE il.variant_id > ${lastId}::uuid` : sql``}
      ORDER BY il.variant_id ASC
      LIMIT ${batchLimit}
    `);

    if (res.rows.length === 0) break;
    scanned += res.rows.length;
    lastId = res.rows[res.rows.length - 1]?.variant_id ?? null;

    const batchDrifted: string[] = [];
    for (const r of res.rows) {
      const authSalable = Number(r.salable);
      const authVersion = Number(r.version);
      const sdSalable = r.sd_salable;
      const sdVersion = r.sd_version !== null ? Number(r.sd_version) : null;

      if (sdSalable === null || sdVersion === null || sdSalable !== authSalable || sdVersion !== authVersion) {
        batchDrifted.push(r.variant_id);
      }
    }

    if (batchDrifted.length > 0) {
      drifted += batchDrifted.length;
      driftedVariantIds.push(...batchDrifted);
      if (repair) {
        const repRes = await syncVariantsBatch(batchDrifted);
        repaired += repRes.upserted;
      }
    }

    if (res.rows.length < batchLimit) break;
  }

  let invariantViolations = 0;
  try {
    await assertInvariants(db);
  } catch {
    invariantViolations = 1;
  }

  await db
    .update(reconciliationRuns)
    .set({
      finishedAt: new Date(),
      scanned,
      drifted,
      repaired,
      invariantViolations,
      details: { dryRun, repair, driftedSample: driftedVariantIds.slice(0, 50) },
    })
    .where(sql`id = ${runRow.id}`);

  return {
    runId: runRow.id,
    scanned,
    drifted,
    repaired,
    invariantViolations,
    driftedVariantIds,
  };
}

/**
 * Deterministically replays outbox_events in [fromOutboxId, toOutboxId] by syncing
 * the affected variants in sorted order.
 */
export async function replayOutboxRange(fromOutboxId: number, toOutboxId: number) {
  const db = getDb();
  const res = await db.execute<{ aggregate_id: string }>(sql`
    SELECT DISTINCT aggregate_id
    FROM outbox_events
    WHERE id >= ${fromOutboxId} AND id <= ${toOutboxId}
    ORDER BY aggregate_id ASC
  `);

  const variantIds = res.rows.map((r) => r.aggregate_id);
  if (variantIds.length === 0) {
    return { replayedVariants: 0, upserted: 0 };
  }

  let upserted = 0;
  for (let i = 0; i < variantIds.length; i += 500) {
    const chunk = variantIds.slice(i, i + 500);
    const syncRes = await syncVariantsBatch(chunk);
    upserted += syncRes.upserted;
  }

  return { replayedVariants: variantIds.length, upserted };
}

export async function reindexAll() {
  return rebuildAllProjections(500);
}

/**
 * Stable, ordered SHA-256 checksum over search_documents for replay determinism tests.
 */
export async function computeProjectionChecksum(): Promise<string> {
  const db = getDb();
  const res = await db.execute<{
    variant_id: string;
    salable: number;
    in_stock: boolean;
    price_cents: number;
    source_version: string;
  }>(sql`
    SELECT variant_id, salable, in_stock, price_cents, source_version::text
    FROM search_documents
    ORDER BY variant_id ASC
  `);

  const hash = createHash("sha256");
  for (const r of res.rows) {
    hash.update(`${r.variant_id}:${r.salable}:${r.in_stock}:${r.price_cents}:${r.source_version}\n`);
  }
  return hash.digest("hex");
}

export async function listReconciliationRuns(limit = 20) {
  const db = getDb();
  return db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.id)).limit(limit);
}
