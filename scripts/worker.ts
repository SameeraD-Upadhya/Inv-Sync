import dotenv from "dotenv";
import { runWorkerBatch } from "@/server/modules/queue/worker";
import { getConfig } from "@/server/shared/config";
import { logger } from "@/server/shared/logger";

dotenv.config({ path: ".env.local" });
dotenv.config();

let shuttingDown = false;

process.on("SIGINT", () => {
  logger.info("Worker received SIGINT; shutting down...");
  shuttingDown = true;
});

process.on("SIGTERM", () => {
  logger.info("Worker received SIGTERM; shutting down...");
  shuttingDown = true;
});

async function main() {
  const config = getConfig();
  const workerId = `worker-${process.pid}`;
  let idleMs = 250;

  logger.info("InvSync worker started", { workerId });

  while (!shuttingDown) {
    try {
      const summary = await runWorkerBatch({
        workerId,
        budgetMs: config.WORKER_DRAIN_BUDGET_MS,
        batchSize: config.WORKER_BATCH_SIZE,
        leaseSeconds: config.WORKER_LEASE_SECONDS,
      });

      if (summary.claimed > 0 || summary.relayed > 0) {
        idleMs = 250;
      } else {
        idleMs = Math.min(5000, idleMs * 2);
      }
    } catch (err) {
      logger.error("Worker loop iteration failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      idleMs = Math.min(5000, idleMs * 2);
    }

    if (!shuttingDown) {
      await new Promise((r) => setTimeout(r, idleMs));
    }
  }

  logger.info("InvSync worker stopped cleanly", { workerId });
}

main().catch((err) => {
  console.error("Worker fatal error:", err);
  process.exit(1);
});
