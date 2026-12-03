import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchDocuments } from "@/server/db/schema";
import { adjustStock, assertInvariants } from "@/server/modules/inventory";
import { runWorkerBatch } from "@/server/modules/queue/worker";
import {
  rebuildAllProjections,
  searchIndex,
  syncProductFanOut,
  syncVariantById,
  syncVariantsBatch,
} from "@/server/modules/search";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";
import { createTestVariant } from "../helpers/inventory-test-helper";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = testUrl;
  pool = new Pool({ connectionString: testUrl, max: 10 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Search Synchronization Engine (real PostgreSQL)", () => {
  it("T11 & end-to-end: inventory change -> outbox -> worker drain -> projection matches", async () => {
    const { variantId, sku } = await createTestVariant(db, 10, "SYNC-E2E");
    await adjustStock({ variantId, delta: 5, reason: "sync_test" });

    await runWorkerBatch({ workerId: "sync-test-worker", batchSize: 10000, budgetMs: 10_000 });

    const [doc] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));
    expect(doc).toBeDefined();
    expect(doc.salable).toBe(15);
    expect(doc.inStock).toBe(true);
    expect(doc.sourceVersion).toBe(2);

    // Duplicate sync is idempotent
    const dup = await syncVariantById(variantId);
    expect(dup.staleIgnored).toBe(1);

    // FTS query finds the synced variant
    const qRes = await searchIndex.query({ q: sku, inStock: true });
    expect(qRes.items.some((i) => i.variantId === variantId)).toBe(true);

    await assertInvariants(db);
  }, 30_000);

  it("T12: out-of-order stale version is ignored and never decreases source_version", async () => {
    const { variantId } = await createTestVariant(db, 10, "SYNC-STALE");
    await adjustStock({ variantId, delta: 2 });
    await syncVariantById(variantId);

    const staleRes = await searchIndex.applyVolatileBatch([
      {
        variantId,
        salable: 999,
        inStock: true,
        priceCents: 100,
        sourceVersion: 1, // older than 2
      },
    ]);
    expect(staleRes.updated).toBe(0);
    expect(staleRes.staleIgnored).toBe(1);

    const [doc] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));
    expect(doc.salable).toBe(12);
    expect(doc.sourceVersion).toBe(2);

    await assertInvariants(db);
  }, 30_000);

  it("T13: partial batch failure isolates poison variant without blocking healthy ones", async () => {
    const { variantId } = await createTestVariant(db, 7, "SYNC-PARTIAL");
    const res = await syncVariantsBatch([variantId, "not-a-valid-uuid"]);
    expect(res.upserted).toBe(1);
    expect(res.failedIds).toEqual(["not-a-valid-uuid"]);

    await assertInvariants(db);
  }, 30_000);

  it("T16 & fan-out: product fan-out and full reindex converge in batched statements", async () => {
    const { productId, variantId } = await createTestVariant(db, 4, "SYNC-FAN");
    const fanRes = await syncProductFanOut(productId, 500);
    expect(fanRes.totalUpserted).toBeGreaterThanOrEqual(1);

    const rebuildRes = await rebuildAllProjections(500);
    expect(rebuildRes.totalUpserted).toBeGreaterThanOrEqual(1);
    expect(rebuildRes.statementCount).toBeGreaterThanOrEqual(3);

    const [doc] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));
    expect(doc.salable).toBe(4);

    await assertInvariants(db);
  }, 30_000);
});
