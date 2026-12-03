import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  inventoryLevels,
  labRuns,
  products,
  stockMovements,
  variants,
} from "@/server/db/schema";
import { assertInvariants } from "@/server/modules/inventory";
import { reserve } from "@/server/modules/reservations";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DIRECT_DATABASE_URL or DATABASE_URL must be set.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url, max: 40 });
  const db = drizzle(pool);

  try {
    const stock = 100;
    const buyers = 1000;
    const concurrency = 40;

    const [prod] = await db
      .insert(products)
      .values({ title: `Bench Product ${Date.now()}`, basePriceCents: 5000 })
      .returning({ id: products.id });

    const [variant] = await db
      .insert(variants)
      .values({ productId: prod.id, sku: `BENCH-${Date.now()}`, priceCents: 5000 })
      .returning({ id: variants.id });

    await db.insert(inventoryLevels).values({
      variantId: variant.id,
      onHand: stock,
      reserved: 0,
      version: 1,
    });
    await db.insert(stockMovements).values({
      variantId: variant.id,
      kind: "INITIAL",
      deltaOnHand: stock,
      deltaReserved: 0,
      resultingVersion: 1,
      reason: "bench",
    });

    const [run] = await db
      .insert(labRuns)
      .values({ kind: "perf", config: { stock, buyers, concurrency }, status: "running" })
      .returning({ id: labRuns.id });

    const latencies: number[] = [];
    let nextIdx = 0;
    let succeeded = 0;
    let rejected = 0;
    const t0 = performance.now();

    async function worker() {
      while (true) {
        const idx = nextIdx++;
        if (idx >= buyers) break;
        const s = performance.now();
        try {
          await reserve({ variantId: variant.id, buyerId: `bench-${idx}`, quantity: 1 });
          succeeded += 1;
        } catch {
          rejected += 1;
        } finally {
          latencies.push(performance.now() - s);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    const durationMs = Math.round(performance.now() - t0);
    latencies.sort((a, b) => a - b);
    const pct = (p: number) =>
      Number((latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0).toFixed(1));

    await assertInvariants(db);

    const summary = {
      stock,
      buyers,
      concurrency,
      succeeded,
      rejected,
      oversold: Math.max(0, succeeded - stock),
      durationMs,
      throughputRps: Number(((buyers / durationMs) * 1000).toFixed(1)),
      p50Ms: pct(0.5),
      p95Ms: pct(0.95),
      p99Ms: pct(0.99),
    };

    await db
      .update(labRuns)
      .set({ status: "completed", summary, finishedAt: new Date() })
      .where(eq(labRuns.id, run.id));

    console.log("Benchmark complete:", JSON.stringify(summary));
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
