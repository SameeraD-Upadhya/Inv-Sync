import dotenv from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { count, sql } from "drizzle-orm";
import { Pool } from "pg";
import {
  inventoryLevels,
  products,
  stockMovements,
  variants,
} from "@/server/db/schema";

dotenv.config({ path: ".env.local" });
dotenv.config();

// Mulberry32 seeded PRNG for reproducible datasets
function createRng(seed: number) {
  let a = seed >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZES = ["XS", "S", "M", "L", "XL"];
const COLORS = ["Black", "White", "Navy", "Olive", "Crimson"];
const BRANDS = ["Apex", "Velo", "Kinetix", "Nova", "Pulse"];

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const isLarge = args.includes("--profile") && args[args.indexOf("--profile") + 1] === "large";
  const seedNum = Number(process.env.SEED ?? 42);

  if (force && process.env.NODE_ENV === "production") {
    console.error("ERROR: --force is blocked in production.");
    process.exit(1);
  }

  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DIRECT_DATABASE_URL or DATABASE_URL must be set.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url, max: 5 });
  const db = drizzle(pool);

  try {
    const existing = await db.select({ value: count() }).from(products);
    if ((existing[0]?.value ?? 0) > 0) {
      if (!force) {
        console.error("ERROR: Database already contains products. Pass --force to truncate and re-seed.");
        process.exit(1);
      }
      console.log("Truncating existing catalog/inventory tables (--force)...");
      await db.execute(
        sql`TRUNCATE TABLE lab_attempts, lab_runs, reconciliation_runs, search_documents, jobs, outbox_events, idempotency_keys, payments, orders, reservations, stock_movements, inventory_levels, variants, products RESTART IDENTITY CASCADE`
      );
    }

    const rng = createRng(seedNum);
    const productCount = isLarge ? 2000 : 200;
    const BATCH_SIZE = 500;

    console.log(`Seeding ${productCount} products (SEED=${seedNum}, profile=${isLarge ? "large" : "default"})...`);

    const productRows: (typeof products.$inferInsert)[] = [];
    for (let i = 0; i < productCount; i++) {
      const brand = BRANDS[Math.floor(rng() * BRANDS.length)];
      const basePriceCents = (Math.floor(rng() * 150) + 15) * 100;
      productRows.push({
        title: `${brand} Performance Item ${i + 1}`,
        brand,
        description: `Flash-sale catalog item ${i + 1} by ${brand}`,
        basePriceCents,
      });
    }

    const insertedProducts: { id: string; basePriceCents: number }[] = [];
    for (let i = 0; i < productRows.length; i += BATCH_SIZE) {
      const batch = productRows.slice(i, i + BATCH_SIZE);
      try {
        const res = await db
          .insert(products)
          .values(batch)
          .returning({ id: products.id, basePriceCents: products.basePriceCents });
        insertedProducts.push(...res);
      } catch (err) {
        console.error(`Product batch ${i / BATCH_SIZE + 1} failed:`, err);
        throw err;
      }
    }

    const variantRows: (typeof variants.$inferInsert)[] = [];
    for (let pIdx = 0; pIdx < insertedProducts.length; pIdx++) {
      const prod = insertedProducts[pIdx];
      const vCount = 3 + Math.floor(rng() * 10); // 3 to 12 variants
      for (let v = 0; v < vCount; v++) {
        const size = SIZES[v % SIZES.length];
        const color = COLORS[Math.floor(v / SIZES.length) % COLORS.length];
        variantRows.push({
          productId: prod.id,
          sku: `SKU-${String(pIdx + 1).padStart(4, "0")}-${size}-${color.toUpperCase()}-${v}`,
          attributes: { size, color },
          priceCents: prod.basePriceCents,
        });
      }
    }

    // Add 3 special flash-sale variants (stock 1, 10, 100) on the first product
    const flashProduct = insertedProducts[0];
    const flashSkus = ["FLASH-STOCK-1", "FLASH-STOCK-10", "FLASH-STOCK-100"];
    for (const sku of flashSkus) {
      variantRows.push({
        productId: flashProduct.id,
        sku,
        attributes: { size: "OS", color: "Limited" },
        priceCents: 9900,
      });
    }

    const insertedVariants: { id: string; sku: string }[] = [];
    for (let i = 0; i < variantRows.length; i += BATCH_SIZE) {
      const batch = variantRows.slice(i, i + BATCH_SIZE);
      try {
        const res = await db
          .insert(variants)
          .values(batch)
          .returning({ id: variants.id, sku: variants.sku });
        insertedVariants.push(...res);
      } catch (err) {
        console.error(`Variant batch ${i / BATCH_SIZE + 1} failed:`, err);
        throw err;
      }
    }

    const invRows: (typeof inventoryLevels.$inferInsert)[] = [];
    const movementRows: (typeof stockMovements.$inferInsert)[] = [];
    let totalStockChecksum = 0;

    for (const v of insertedVariants) {
      let onHand: number;
      if (v.sku === "FLASH-STOCK-1") onHand = 1;
      else if (v.sku === "FLASH-STOCK-10") onHand = 10;
      else if (v.sku === "FLASH-STOCK-100") onHand = 100;
      else onHand = Math.floor(rng() * 501); // 0..500

      totalStockChecksum += onHand;
      invRows.push({
        variantId: v.id,
        onHand,
        reserved: 0,
        version: 1,
      });
      movementRows.push({
        variantId: v.id,
        kind: "INITIAL",
        deltaOnHand: onHand,
        deltaReserved: 0,
        resultingVersion: 1,
        reason: "seed",
      });
    }

    for (let i = 0; i < invRows.length; i += BATCH_SIZE) {
      const invBatch = invRows.slice(i, i + BATCH_SIZE);
      const movBatch = movementRows.slice(i, i + BATCH_SIZE);
      try {
        await db.transaction(async (tx) => {
          await tx.insert(inventoryLevels).values(invBatch);
          await tx.insert(stockMovements).values(movBatch);
        });
      } catch (err) {
        console.error(`Inventory/movement batch ${i / BATCH_SIZE + 1} failed:`, err);
        throw err;
      }
    }

    console.log(
      `Seed complete: products=${insertedProducts.length}, variants=${insertedVariants.length}, total_stock_checksum=${totalStockChecksum}`
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
