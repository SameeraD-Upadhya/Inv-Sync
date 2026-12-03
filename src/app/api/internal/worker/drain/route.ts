import { NextResponse } from "next/server";
import { z } from "zod";
import { runWorkerBatch } from "@/server/modules/queue/worker";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  budgetMs: z.number().int().min(100).max(45_000).optional(),
  batchSize: z.number().int().min(1).max(500).optional(),
});

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.WORKER_SECRET);
    const body = bodySchema.parse(await req.json().catch(() => ({})));

    const summary = await runWorkerBatch({
      workerId: `drain-${Date.now()}`,
      budgetMs: body.budgetMs ?? config.WORKER_DRAIN_BUDGET_MS,
      batchSize: body.batchSize ?? config.WORKER_BATCH_SIZE,
      leaseSeconds: config.WORKER_LEASE_SECONDS,
    });

    return NextResponse.json({ data: summary });
  } catch (err) {
    return errorResponse(err);
  }
}
