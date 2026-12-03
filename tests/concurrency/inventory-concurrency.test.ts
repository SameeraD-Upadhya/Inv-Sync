import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventoryLevels, outboxEvents, stockMovements } from "@/server/db/schema";
import { adjustStock, assertInvariants } from "@/server/modules/inventory";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";
import { createTestVariant } from "../helpers/inventory-test-helper";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = testUrl;
  process.env.DB_POOL_MAX = "25";
  pool = new Pool({ connectionString: testUrl, max: 25 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Core Inventory Engine (concurrency on real PostgreSQL)", () => {
  it("200 parallel +1 adjusts yield exact +200 on_hand, 200 movements, 200 outbox rows", async () => {
    const { variantId } = await createTestVariant(db, 0, "CONC-200");

    let inFlight = 0;
    let peakInFlight = 0;

    const tasks = Array.from({ length: 200 }, (_, i) =>
      (async () => {
        inFlight += 1;
        if (inFlight > peakInFlight) peakInFlight = inFlight;
        try {
          return await adjustStock({ variantId, delta: 1, reason: `conc_${i}` });
        } finally {
          inFlight -= 1;
        }
      })()
    );

    const results = await Promise.all(tasks);
    expect(results).toHaveLength(200);
    expect(peakInFlight).toBeGreaterThan(1);

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.onHand).toBe(200);

    const movements = await db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.variantId, variantId));
    // 1 INITIAL + 200 RESTOCK
    expect(movements).toHaveLength(201);

    const outbox = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, variantId));
    expect(outbox).toHaveLength(200);

    await assertInvariants(db);
  }, 30_000);

  it("mixed +/- parallel adjusts never produce negative on_hand or reserved > on_hand", async () => {
    const { variantId } = await createTestVariant(db, 20, "CONC-MIX");

    const tasks = Array.from({ length: 100 }, (_, i) => {
      const delta = i % 2 === 0 ? 5 : -10;
      return adjustStock({ variantId, delta, reason: `mix_${i}` }).catch(() => null);
    });

    await Promise.all(tasks);

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.onHand).toBeGreaterThanOrEqual(0);
    expect(inv.reserved).toBeLessThanOrEqual(inv.onHand);

    await assertInvariants(db);
  }, 30_000);
});
