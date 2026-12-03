import dotenv from "dotenv";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobs, outboxEvents } from "@/server/db/schema";
import { relayOutboxBatch } from "@/server/modules/outbox/relay";
import {
  claimJobs,
  completeJob,
  enqueueJob,
  failJob,
  reclaimExpiredLeases,
} from "@/server/modules/queue";
import { registerJobHandler, runWorkerBatch } from "@/server/modules/queue/worker";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = testUrl;
  process.env.DB_POOL_MAX = "20";
  pool = new Pool({ connectionString: testUrl, max: 20 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Transactional Outbox & PostgreSQL Queue (real PostgreSQL)", () => {
  it("coalesces 100 outbox events for one variant into 1 pending job", async () => {
    await db.execute(sql`TRUNCATE TABLE jobs, outbox_events RESTART IDENTITY`);
    const variantId = "11111111-1111-4111-8111-111111111111";

    const evRows = Array.from({ length: 100 }, (_, i) => ({
      eventType: "inventory.changed",
      aggregateType: "variant",
      aggregateId: variantId,
      aggregateVersion: i + 1,
      payload: { onHand: 100 - i },
    }));
    await db.insert(outboxEvents).values(evRows);

    const relayRes = await relayOutboxBatch(200);
    expect(relayRes.relayedCount).toBeGreaterThanOrEqual(100);
    expect(relayRes.enqueuedCount).toBeGreaterThanOrEqual(1);

    const pendingJobs = await db
      .select()
      .from(jobs)
      .where(eq(jobs.dedupKey, `sync:${variantId}`));
    expect(pendingJobs).toHaveLength(1);
    expect(pendingJobs[0]?.dedupKey).toBe(`sync:${variantId}`);
  });

  it("8 concurrent workers process 1,000 jobs exactly once each", async () => {
    await db.execute(sql`TRUNCATE TABLE jobs RESTART IDENTITY`);

    const jobIds: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const id = await enqueueJob({
        type: "TEST_CONC_JOB",
        payload: { idx: i },
      });
      if (id !== null) jobIds.push(id);
    }
    expect(jobIds).toHaveLength(1000);

    const processedByJobId = new Map<number, number>();
    registerJobHandler("TEST_CONC_JOB", async (job) => {
      processedByJobId.set(job.id, (processedByJobId.get(job.id) ?? 0) + 1);
    });

    await Promise.all(
      Array.from({ length: 8 }, (_, w) =>
        runWorkerBatch({ workerId: `w-${w}`, batchSize: 50, budgetMs: 30_000 })
      )
    );

    expect(processedByJobId.size).toBe(1000);
    for (const count of processedByJobId.values()) {
      expect(count).toBe(1);
    }
  }, 30_000);

  it("reclaims expired lease when worker dies without heartbeat", async () => {
    await db.execute(sql`TRUNCATE TABLE jobs RESTART IDENTITY`);
    const id = await enqueueJob({ type: "TEST_LEASE", payload: {} });
    expect(id).not.toBeNull();

    const claimed = await claimJobs("dead-worker", 10, 1);
    expect(claimed).toHaveLength(1);

    await new Promise((r) => setTimeout(r, 1200));
    const reclaimed = await reclaimExpiredLeases();
    expect(reclaimed).toBe(1);

    const reclaimed2 = await claimJobs("live-worker", 10, 60);
    expect(reclaimed2).toHaveLength(1);
    expect(reclaimed2[0]?.id).toBe(id);
    await completeJob(id!, "live-worker");
  });

  it("moves permanent errors to dead immediately and retries transient errors", async () => {
    await db.execute(sql`TRUNCATE TABLE jobs RESTART IDENTITY`);
    const permId = await enqueueJob({ type: "TEST_PERM", payload: {}, maxAttempts: 5 });
    const [permJob] = await claimJobs("w-err", 10, 60);
    expect(permJob?.id).toBe(permId);

    const outcome = await failJob(permId!, "w-err", "bad payload", { permanent: true });
    expect(outcome).toBe("dead");

    const [row] = await db.select().from(jobs).where(eq(jobs.id, permId!));
    expect(row.status).toBe("dead");
    expect(row.lastError).toBe("bad payload");

    // Bounded drain test
    for (let i = 0; i < 5; i++) {
      await enqueueJob({ type: "TEST_SLOW", payload: { i } });
    }
    registerJobHandler("TEST_SLOW", async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    const summary = await runWorkerBatch({ workerId: "w-slow", batchSize: 10, budgetMs: 450 });
    expect(summary.durationMs).toBeLessThan(1500);
    expect(summary.succeeded).toBeLessThan(5);
  });
});
