import { relayOutboxBatch } from "@/server/modules/outbox/relay";
import { expireDueReservations } from "@/server/modules/reservations";
import { syncProductFanOut, syncVariantById } from "@/server/modules/search";
import {
  claimJobs,
  completeJob,
  failJob,
  reclaimExpiredLeases,
  type ClaimedJob,
} from "@/server/modules/queue/service";
import { logger } from "@/server/shared/logger";

export type JobHandler = (job: ClaimedJob) => Promise<void>;

export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

const registry = new Map<string, JobHandler>();

export function registerJobHandler(type: string, handler: JobHandler): void {
  registry.set(type, handler);
}

// Default handlers
registerJobHandler("SYNC_VARIANT", async (job) => {
  const variantId = job.payload.variantId;
  if (typeof variantId !== "string" || !variantId) {
    throw new PermanentJobError("SYNC_VARIANT missing variantId");
  }
  const res = await syncVariantById(variantId);
  if (res.failedIds.length > 0) {
    throw new Error(`Failed to sync variant ${variantId}`);
  }
});

registerJobHandler("SYNC_PRODUCT", async (job) => {
  const productId = job.payload.productId;
  if (typeof productId !== "string" || !productId) {
    throw new PermanentJobError("SYNC_PRODUCT missing productId");
  }
  await syncProductFanOut(productId);
});

registerJobHandler("EXPIRE_RESERVATIONS", async () => {
  await expireDueReservations(100);
});

registerJobHandler("RECONCILE", async () => {
  const { reconcile } = await import("@/server/modules/recovery");
  await reconcile({ dryRun: false, repair: true, limit: 5000 });
});

export interface WorkerBatchOptions {
  budgetMs?: number;
  batchSize?: number;
  leaseSeconds?: number;
  workerId: string;
}

export interface WorkerBatchSummary {
  relayed: number;
  reclaimed: number;
  claimed: number;
  succeeded: number;
  failed: number;
  durationMs: number;
}

export async function runWorkerBatch(options: WorkerBatchOptions): Promise<WorkerBatchSummary> {
  const start = performance.now();
  const budgetMs = options.budgetMs ?? 45_000;
  const batchSize = options.batchSize ?? 100;
  const leaseSeconds = options.leaseSeconds ?? 60;

  let relayed = 0;
  let reclaimed = 0;
  let claimed = 0;
  let succeeded = 0;
  let failed = 0;

  reclaimed = await reclaimExpiredLeases();
  const relayRes = await relayOutboxBatch(batchSize);
  relayed = relayRes.relayedCount;

  while (performance.now() - start < budgetMs) {
    const jobs = await claimJobs(options.workerId, batchSize, leaseSeconds);
    if (jobs.length === 0) break;
    claimed += jobs.length;

    for (const job of jobs) {
      if (performance.now() - start >= budgetMs) break;
      const handler = registry.get(job.type);
      if (!handler) {
        await failJob(job.id, options.workerId, `No handler registered for ${job.type}`, {
          permanent: true,
        });
        failed += 1;
        continue;
      }

      try {
        await handler(job);
        await completeJob(job.id, options.workerId);
        succeeded += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const permanent = err instanceof PermanentJobError;
        logger.error("Job execution failed", { jobId: job.id, type: job.type, error: msg });
        await failJob(job.id, options.workerId, msg, { permanent });
        failed += 1;
      }
    }
  }

  return {
    relayed,
    reclaimed,
    claimed,
    succeeded,
    failed,
    durationMs: Math.round(performance.now() - start),
  };
}
