import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  inventoryLevels,
  labRuns,
  products,
  stockMovements,
  variants,
} from "@/server/db/schema";
import { assertInvariants } from "@/server/modules/inventory";
import { reserve } from "@/server/modules/reservations";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  stock: z.number().int().min(1).max(100).default(1),
  buyers: z.number().int().min(1).max(1000).default(100),
  concurrency: z.number().int().min(1).max(40).default(25),
});

export async function POST(req: Request) {
  try {
    const body = bodySchema.parse(await req.json().catch(() => ({})));
    const db = getDb();

    const [prod] = await db
      .insert(products)
      .values({ title: `Flash Sale Sim ${Date.now()}`, basePriceCents: 9900 })
      .returning({ id: products.id });

    const [variant] = await db
      .insert(variants)
      .values({
        productId: prod.id,
        sku: `LAB-FLASH-${Date.now()}`,
        priceCents: 9900,
      })
      .returning({ id: variants.id, sku: variants.sku });

    await db.insert(inventoryLevels).values({
      variantId: variant.id,
      onHand: body.stock,
      reserved: 0,
      version: 1,
    });
    await db.insert(stockMovements).values({
      variantId: variant.id,
      kind: "INITIAL",
      deltaOnHand: body.stock,
      deltaReserved: 0,
      resultingVersion: 1,
      reason: "flash_sale_lab",
    });

    const [run] = await db
      .insert(labRuns)
      .values({
        kind: "flash_sale",
        config: body,
        status: "running",
      })
      .returning({ id: labRuns.id });

    const start = performance.now();
    let nextIdx = 0;
    let succeeded = 0;
    let rejected = 0;

    async function worker() {
      while (true) {
        const idx = nextIdx++;
        if (idx >= body.buyers) break;
        try {
          await reserve({
            variantId: variant.id,
            buyerId: `lab-buyer-${idx}`,
            quantity: 1,
          });
          succeeded += 1;
        } catch {
          rejected += 1;
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(body.concurrency, body.buyers) }, () => worker())
    );
    const durationMs = Math.round(performance.now() - start);

    let invariantsOk = true;
    try {
      await assertInvariants(db);
    } catch {
      invariantsOk = false;
    }

    const summary = {
      variantId: variant.id,
      sku: variant.sku,
      stock: body.stock,
      buyers: body.buyers,
      succeeded,
      rejected,
      oversold: Math.max(0, succeeded - body.stock),
      durationMs,
      invariantsOk,
    };

    await db
      .update(labRuns)
      .set({ status: "completed", summary, finishedAt: new Date() })
      .where((await import("drizzle-orm")).eq(labRuns.id, run.id));

    return NextResponse.json({ data: { runId: run.id, ...summary } });
  } catch (err) {
    return errorResponse(err);
  }
}
