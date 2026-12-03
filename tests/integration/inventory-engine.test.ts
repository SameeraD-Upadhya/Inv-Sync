import dotenv from "dotenv";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventoryLevels, outboxEvents, products, stockMovements, variants } from "@/server/db/schema";
import { adjustStock, assertInvariants, bulkAdjust } from "@/server/modules/inventory";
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

describe("Core Inventory Engine (integration)", () => {
  it("adjusts stock atomically, records movement + outbox, and rejects insufficient stock", async () => {
    const { variantId } = await createTestVariant(db, 10, "INV-ADJ");

    const res = await adjustStock({ variantId, delta: 5, reason: "restock" });
    expect(res.onHand).toBe(15);
    expect(res.version).toBe(2);

    await expect(adjustStock({ variantId, delta: -20, reason: "bad_adjust" })).rejects.toThrow(
      /INSUFFICIENT_STOCK|Cannot adjust stock/
    );

    const outboxRows = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, variantId));
    expect(outboxRows.length).toBe(1);

    await assertInvariants(db);
  });

  it("replays idempotent adjustStock without double-adjusting", async () => {
    const { variantId } = await createTestVariant(db, 10, "INV-IDEM");
    const key = `idem-${Date.now()}`;

    const first = await adjustStock({ variantId, delta: 3, idempotencyKey: key });
    expect(first.onHand).toBe(13);
    expect(first.replayed).toBeUndefined();

    const second = await adjustStock({ variantId, delta: 3, idempotencyKey: key });
    expect(second.onHand).toBe(13);
    expect(second.replayed).toBe(true);

    await assertInvariants(db);
  });

  it("bulkAdjust 5,000 variants in chunked set-based SQL", async () => {
    const [prod] = await db
      .insert(products)
      .values({ title: "Bulk 5k Product", basePriceCents: 1000 })
      .returning({ id: products.id });

    const variantIds: string[] = [];
    const BATCH = 500;
    for (let i = 0; i < 5000; i += BATCH) {
      const vRows = Array.from({ length: BATCH }, (_, j) => ({
        productId: prod.id,
        sku: `BULK5K-${Date.now()}-${i + j}`,
        priceCents: 1000,
      }));
      const inserted = await db.insert(variants).values(vRows).returning({ id: variants.id });
      const ids = inserted.map((r) => r.id);
      variantIds.push(...ids);

      await db.insert(inventoryLevels).values(ids.map((id) => ({ variantId: id, onHand: 10, reserved: 0, version: 1 })));
      await db.insert(stockMovements).values(
        ids.map((id) => ({
          variantId: id,
          kind: "INITIAL",
          deltaOnHand: 10,
          deltaReserved: 0,
          resultingVersion: 1,
        }))
      );
    }

    const items = variantIds.map((variantId) => ({ variantId, delta: 2 }));
    const res = await bulkAdjust(items, "bulk_5k_test");

    expect(res.updatedCount).toBe(5000);
    expect(res.failedVariants).toHaveLength(0);
    // 10 chunks * 3 statements/chunk = 30 statements
    expect(res.statementCount).toBeLessThanOrEqual(30);

    await assertInvariants(db);
  }, 30_000);

  it("assertInvariants detects an injected violation", async () => {
    const { variantId } = await createTestVariant(db, 10, "INV-VIOL");

    await expect(
      db.transaction(async (tx) => {
        await tx.execute(sql`ALTER TABLE inventory_levels DROP CONSTRAINT reserved_le_on_hand`);
        await tx.execute(sql`UPDATE inventory_levels SET reserved = 20 WHERE variant_id = ${variantId}`);
        await assertInvariants(tx);
      })
    ).rejects.toThrow(/Invariant violation/);
  });
});
