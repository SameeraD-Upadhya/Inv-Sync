import dotenv from "dotenv";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchDocuments } from "@/server/db/schema";
import { adjustStock, assertInvariants } from "@/server/modules/inventory";
import {
  computeProjectionChecksum,
  reclaimLeases,
  reconcile,
  reindexAll,
  replayOutboxRange,
} from "@/server/modules/recovery";
import { syncVariantById } from "@/server/modules/search";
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

describe("Recovery & Reconciliation (real PostgreSQL)", () => {
  it("T15: detects injected drift on dryRun, repairs on repair run, then reports 0 drift", async () => {
    const { variantId } = await createTestVariant(db, 10, "REC-DRIFT");
    await adjustStock({ variantId, delta: 5 });
    await syncVariantById(variantId);

    // Inject drift directly into search_documents
    await db
      .update(searchDocuments)
      .set({ salable: 999, sourceVersion: 1 })
      .where(eq(searchDocuments.variantId, variantId));

    const dry = await reconcile({ dryRun: true, limit: 100000 });
    expect(dry.drifted).toBeGreaterThanOrEqual(1);
    expect(dry.repaired).toBe(0);
    expect(dry.driftedVariantIds).toContain(variantId);

    const fixed = await reconcile({ dryRun: false, repair: true, limit: 100000 });
    expect(fixed.repaired).toBeGreaterThanOrEqual(1);

    const [doc] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));
    expect(doc.salable).toBe(15);

    const second = await reconcile({ dryRun: true, limit: 100000 });
    expect(second.driftedVariantIds).not.toContain(variantId);

    await assertInvariants(db);
  }, 30_000);

  it("T14: replay determinism yields identical projection state across runs", async () => {
    const { variantId } = await createTestVariant(db, 8, "REC-REPLAY");
    await adjustStock({ variantId, delta: 4 });

    await replayOutboxRange(1, 1_000_000);
    const [doc1] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));

    await replayOutboxRange(1, 1_000_000);
    const [doc2] = await db
      .select()
      .from(searchDocuments)
      .where(eq(searchDocuments.variantId, variantId));

    expect(doc2.salable).toBe(12);
    expect(doc2.sourceVersion).toBe(doc1.sourceVersion);

    const checksum = await computeProjectionChecksum();
    expect(checksum).toMatch(/^[a-f0-9]{64}$/);

    const leaseRes = await reclaimLeases();
    expect(leaseRes.reclaimedCount).toBeGreaterThanOrEqual(0);

    await assertInvariants(db);
  }, 30_000);
});
