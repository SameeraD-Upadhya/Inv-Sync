import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { labRuns, searchDocuments } from "@/server/db/schema";
import { adjustStock, assertInvariants } from "@/server/modules/inventory";
import { claimJobs, completeJob, enqueueJob } from "@/server/modules/queue";
import { reclaimLeases, reconcile } from "@/server/modules/recovery";
import { syncVariantById } from "@/server/modules/search";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  scenario: z.enum(["lease_expiry", "drift_repair"]),
});

export async function POST(req: Request) {
  try {
    const { scenario } = bodySchema.parse(await req.json());
    const db = getDb();

    const [run] = await db
      .insert(labRuns)
      .values({ kind: "chaos", config: { scenario }, status: "running" })
      .returning({ id: labRuns.id });

    let passed = false;
    let details: Record<string, unknown> = {};

    if (scenario === "lease_expiry") {
      const jobId = await enqueueJob({ type: "SYNC_VARIANT", payload: { variantId: "chaos" } });
      await claimJobs("chaos-dead-worker", 1, 1);
      await new Promise((r) => setTimeout(r, 1200));
      const { reclaimedCount } = await reclaimLeases();
      const reclaimed = await claimJobs("chaos-live-worker", 10, 60);
      for (const j of reclaimed) {
        await completeJob(j.id, "chaos-live-worker");
      }
      passed = reclaimedCount >= 1;
      details = { jobId, reclaimedCount };
    } else if (scenario === "drift_repair") {
      const [doc] = await db.select().from(searchDocuments).limit(1);
      if (doc) {
        await adjustStock({ variantId: doc.variantId, delta: 1, reason: "chaos_drift" });
        await syncVariantById(doc.variantId);
        await db
          .update(searchDocuments)
          .set({ salable: 99999, sourceVersion: 0 })
          .where(eq(searchDocuments.variantId, doc.variantId));
        const rec = await reconcile({ dryRun: false, repair: true, limit: 100000 });
        passed = rec.repaired >= 1 && rec.invariantViolations === 0;
        details = { variantId: doc.variantId, repaired: rec.repaired };
      } else {
        passed = true;
        details = { note: "No search_documents rows to drift; skipped" };
      }
    }

    let invariantsOk = true;
    try {
      await assertInvariants(db);
    } catch {
      invariantsOk = false;
    }

    const summary = { scenario, passed, invariantsOk, details };
    await db
      .update(labRuns)
      .set({ status: "completed", summary, finishedAt: new Date() })
      .where(eq(labRuns.id, run.id));

    return NextResponse.json({ data: { runId: run.id, ...summary } });
  } catch (err) {
    return errorResponse(err);
  }
}
