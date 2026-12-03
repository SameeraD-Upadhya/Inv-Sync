import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventoryLevels, reservations } from "@/server/db/schema";
import { assertInvariants } from "@/server/modules/inventory";
import {
  expireDueReservations,
  releaseReservation,
  reserve,
} from "@/server/modules/reservations";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";
import { createTestVariant } from "../helpers/inventory-test-helper";
import { runConcurrent } from "./harness";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = testUrl;
  process.env.DB_POOL_MAX = "40";
  pool = new Pool({ connectionString: testUrl, max: 40 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Concurrent Reservation Engine (real PostgreSQL)", () => {
  it("T01: 1 item, 100 concurrent buyers -> exactly 1 success, 99 rejected, 0 oversell", async () => {
    const { variantId } = await createTestVariant(db, 1, "T01");

    const res = await runConcurrent(100, 40, (i) =>
      reserve({ variantId, buyerId: `buyer-${i}`, quantity: 1 })
    );

    expect(res.peakInFlight).toBeGreaterThan(1);
    expect(res.succeeded).toBe(1);
    expect(res.failed).toBe(99);

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.reserved).toBe(1);
    expect(inv.onHand).toBe(1);

    await assertInvariants(db);
  }, 30_000);

  it("T02: 10 items, 1,000 concurrent buyers -> exactly 10 successes, 990 rejected", async () => {
    const { variantId } = await createTestVariant(db, 10, "T02");

    const res = await runConcurrent(1000, 40, (i) =>
      reserve({ variantId, buyerId: `buyer-${i}`, quantity: 1 })
    );

    expect(res.peakInFlight).toBeGreaterThan(1);
    expect(res.succeeded).toBe(10);
    expect(res.failed).toBe(990);

    await assertInvariants(db);
  }, 60_000);

  it("T03: 100 items, 10,000 concurrent buyers -> exactly 100 successes, 9,900 rejected", async () => {
    const { variantId } = await createTestVariant(db, 100, "T03");

    const res = await runConcurrent(10000, 40, (i) =>
      reserve({ variantId, buyerId: `buyer-${i}`, quantity: 1 })
    );

    expect(res.peakInFlight).toBeGreaterThan(1);
    expect(res.succeeded).toBe(100);
    expect(res.failed).toBe(9900);
    console.log(
      `T03 measured: durationMs=${res.durationMs.toFixed(1)}, p50=${res.p50Ms.toFixed(1)}ms, p95=${res.p95Ms.toFixed(1)}ms, p99=${res.p99Ms.toFixed(1)}ms`
    );

    await assertInvariants(db);
  }, 120_000);

  it("T05: idempotent retry of both success and OUT_OF_STOCK rejection", async () => {
    const { variantId } = await createTestVariant(db, 1, "T05");
    const okKey = `ok-${Date.now()}`;
    const failKey = `fail-${Date.now()}`;

    const first = await reserve({ variantId, buyerId: "b1", quantity: 1, idempotencyKey: okKey });
    const replay = await reserve({ variantId, buyerId: "b1", quantity: 1, idempotencyKey: okKey });
    expect(replay.id).toBe(first.id);
    expect(replay.replayed).toBe(true);

    await expect(
      reserve({ variantId, buyerId: "b2", quantity: 1, idempotencyKey: failKey })
    ).rejects.toThrow(/Insufficient available stock/);
    await expect(
      reserve({ variantId, buyerId: "b2", quantity: 1, idempotencyKey: failKey })
    ).rejects.toThrow(/idempotent replay/);

    await assertInvariants(db);
  });

  it("T08: expiry using injected clock frees stock and blocks release", async () => {
    const { variantId } = await createTestVariant(db, 5, "T08");
    const t0 = new Date(Date.now() - 120_000);
    const held = await reserve({
      variantId,
      buyerId: "b-exp",
      quantity: 2,
      ttlSeconds: 60,
      clock: { now: () => t0 },
    });

    const t1 = new Date(Date.now() - 10_000);
    const expRes = await expireDueReservations(1000, { now: () => t1 });
    expect(expRes.expiredCount).toBeGreaterThanOrEqual(1);

    await expect(releaseReservation(held.id)).rejects.toThrow(/already in terminal state EXPIRED/);

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.reserved).toBe(0);

    await assertInvariants(db);
  });

  it("release vs expire race: 50 iterations, each reservation reaches exactly one terminal state", async () => {
    const { variantId } = await createTestVariant(db, 50, "RACE");
    const t0 = new Date("2026-12-03T10:00:00.000Z");
    const created: string[] = [];
    for (let i = 0; i < 50; i++) {
      const r = await reserve({
        variantId,
        buyerId: `race-${i}`,
        quantity: 1,
        ttlSeconds: 1,
        clock: { now: () => t0 },
      });
      created.push(r.id);
    }

    const t1 = new Date("2026-12-03T10:05:00.000Z");
    await Promise.all([
      ...created.map((id) => releaseReservation(id, { now: () => t1 }).catch(() => null)),
      expireDueReservations(100, { now: () => t1 }),
    ]);

    for (const id of created) {
      const [row] = await db.select().from(reservations).where(eq(reservations.id, id));
      expect(["RELEASED", "EXPIRED"]).toContain(row.status);
    }

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.reserved).toBe(0);

    await assertInvariants(db);
  }, 30_000);
});
