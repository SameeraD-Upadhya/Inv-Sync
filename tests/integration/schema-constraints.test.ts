import dotenv from "dotenv";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";
import { inventoryLevels, jobs, products, variants } from "@/server/db/schema";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  pool = new Pool({ connectionString: testUrl, max: 5 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Database schema constraints (real PostgreSQL)", () => {
  it("rejects reserved > on_hand via reserved_le_on_hand CHECK", async () => {
    const [prod] = await db
      .insert(products)
      .values({ title: "Test Prod", basePriceCents: 1000 })
      .returning();
    const [variant] = await db
      .insert(variants)
      .values({ productId: prod.id, sku: `TEST-CHK-1-${Date.now()}`, priceCents: 1000 })
      .returning();

    await expect(
      db.insert(inventoryLevels).values({ variantId: variant.id, onHand: 5, reserved: 6 })
    ).rejects.toThrow();
  });

  it("rejects negative on_hand via inventory_on_hand_non_neg CHECK", async () => {
    const [prod] = await db
      .insert(products)
      .values({ title: "Test Prod 2", basePriceCents: 1000 })
      .returning();
    const [variant] = await db
      .insert(variants)
      .values({ productId: prod.id, sku: `TEST-CHK-2-${Date.now()}`, priceCents: 1000 })
      .returning();

    await expect(
      db.insert(inventoryLevels).values({ variantId: variant.id, onHand: -1, reserved: 0 })
    ).rejects.toThrow();
  });

  it("rejects duplicate SKU via UNIQUE constraint", async () => {
    const [prod] = await db
      .insert(products)
      .values({ title: "Test Prod 3", basePriceCents: 1000 })
      .returning();
    const sku = `TEST-DUP-SKU-${Date.now()}`;
    await db.insert(variants).values({ productId: prod.id, sku, priceCents: 1000 });

    await expect(
      db.insert(variants).values({ productId: prod.id, sku, priceCents: 1000 })
    ).rejects.toThrow();
  });

  it("rejects second pending job with same dedup_key via partial unique index", async () => {
    const dedupKey = `sync:test-${Date.now()}`;
    await db.insert(jobs).values({
      type: "SYNC_VARIANT",
      payload: { variantId: "test" },
      dedupKey,
      status: "pending",
    });

    await expect(
      db.insert(jobs).values({
        type: "SYNC_VARIANT",
        payload: { variantId: "test" },
        dedupKey,
        status: "pending",
      })
    ).rejects.toThrow();
  });
});
