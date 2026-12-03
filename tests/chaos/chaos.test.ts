import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertInvariants } from "@/server/modules/inventory";
import { claimJobs, completeJob, enqueueJob } from "@/server/modules/queue";
import { reclaimLeases } from "@/server/modules/recovery";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";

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

describe("Chaos Engineering (real PostgreSQL)", () => {
  it("recovers abandoned job after worker lease expiry and preserves invariants", async () => {
    const jobId = await enqueueJob({ type: "CHAOS_LEASE_TEST", payload: { ok: true } });
    expect(jobId).not.toBeNull();

    const claimed = await claimJobs("dead-chaos-worker", 10, 1);
    expect(claimed.length).toBeGreaterThanOrEqual(1);

    await new Promise((r) => setTimeout(r, 1200));
    const { reclaimedCount } = await reclaimLeases();
    expect(reclaimedCount).toBeGreaterThanOrEqual(1);

    const liveClaimed = await claimJobs("live-chaos-worker", 10, 60);
    for (const j of liveClaimed) {
      await completeJob(j.id, "live-chaos-worker");
    }

    await assertInvariants(db);
  });
});
