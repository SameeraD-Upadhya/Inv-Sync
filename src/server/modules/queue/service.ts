import { and, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { getDb } from "@/server/db/client";
import { jobs } from "@/server/db/schema";
import { logger } from "@/server/shared/logger";

export interface EnqueueJobInput {
  type: string;
  payload: Record<string, unknown>;
  dedupKey?: string;
  maxAttempts?: number;
  runAt?: Date;
}

export async function enqueueJob(
  input: EnqueueJobInput,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance
  txOrDb?: NodePgDatabase<any>
) {
  const db = txOrDb ?? getDb();
  const payloadJson = JSON.stringify(input.payload);
  const maxAttempts = input.maxAttempts ?? 5;
  const runAt = input.runAt ?? new Date();

  const res = await db.execute<{ id: string }>(sql`
    INSERT INTO jobs (type, payload, dedup_key, status, max_attempts, run_at)
    VALUES (${input.type}, ${payloadJson}::jsonb, ${input.dedupKey ?? null}, 'pending', ${maxAttempts}, ${runAt})
    ON CONFLICT (dedup_key) WHERE status = 'pending' AND dedup_key IS NOT NULL
    DO NOTHING
    RETURNING id::text
  `);

  return res.rows[0] ? Number(res.rows[0].id) : null;
}

export interface ClaimedJob {
  id: number;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

export async function claimJobs(
  workerId: string,
  batchSize = 100,
  leaseSeconds = 60
): Promise<ClaimedJob[]> {
  const db = getDb();
  const res = await db.execute<{
    id: string;
    type: string;
    payload: Record<string, unknown>;
    attempts: number;
    max_attempts: number;
  }>(sql`
    WITH next_jobs AS (
      SELECT id
      FROM jobs
      WHERE status = 'pending' AND run_at <= now()
      ORDER BY run_at ASC, id ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE jobs j
    SET status = 'running',
        locked_by = ${workerId},
        locked_until = now() + make_interval(secs => ${leaseSeconds}),
        attempts = j.attempts + 1
    FROM next_jobs nj
    WHERE j.id = nj.id
    RETURNING j.id::text, j.type, j.payload, j.attempts, j.max_attempts
  `);

  return res.rows.map((r) => ({
    id: Number(r.id),
    type: r.type,
    payload: r.payload,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
  }));
}

export async function heartbeatJob(jobId: number, workerId: string, leaseSeconds = 60): Promise<boolean> {
  const db = getDb();
  const res = await db.execute<{ id: string }>(sql`
    UPDATE jobs
    SET locked_until = now() + make_interval(secs => ${leaseSeconds})
    WHERE id = ${jobId} AND status = 'running' AND locked_by = ${workerId}
    RETURNING id::text
  `);
  return res.rows.length > 0;
}

export async function completeJob(jobId: number, workerId: string): Promise<boolean> {
  const db = getDb();
  const updated = await db
    .update(jobs)
    .set({
      status: "succeeded",
      finishedAt: new Date(),
      lockedBy: null,
      lockedUntil: null,
    })
    .where(and(eq(jobs.id, jobId), eq(jobs.status, "running"), eq(jobs.lockedBy, workerId)))
    .returning({ id: jobs.id });

  if (updated.length === 0) {
    logger.warn("Lost lease before completing job", { jobId, workerId });
    return false;
  }
  return true;
}

export function computeBackoffSeconds(attempts: number): number {
  const base = Math.min(300, Math.pow(2, Math.max(0, attempts - 1)) * 5);
  const jitter = Math.floor(Math.random() * 5);
  return base + jitter;
}

export async function failJob(
  jobId: number,
  workerId: string,
  errorMessage: string,
  options: { permanent?: boolean } = {}
): Promise<"dead" | "retried" | "lost_lease"> {
  const db = getDb();
  const [current] = await db
    .select({
      id: jobs.id,
      attempts: jobs.attempts,
      maxAttempts: jobs.maxAttempts,
      status: jobs.status,
      lockedBy: jobs.lockedBy,
    })
    .from(jobs)
    .where(eq(jobs.id, jobId))
    .limit(1);

  if (!current || current.status !== "running" || current.lockedBy !== workerId) {
    logger.warn("Lost lease before failing job", { jobId, workerId });
    return "lost_lease";
  }

  const isDead = options.permanent || current.attempts >= current.maxAttempts;
  if (isDead) {
    await db
      .update(jobs)
      .set({
        status: "dead",
        lastError: errorMessage.slice(0, 1000),
        finishedAt: new Date(),
        lockedBy: null,
        lockedUntil: null,
      })
      .where(and(eq(jobs.id, jobId), eq(jobs.lockedBy, workerId)));
    return "dead";
  }

  const backoffSec = computeBackoffSeconds(current.attempts);
  await db.execute(sql`
    UPDATE jobs
    SET status = 'pending',
        run_at = now() + make_interval(secs => ${backoffSec}),
        last_error = ${errorMessage.slice(0, 1000)},
        locked_by = NULL,
        locked_until = NULL
    WHERE id = ${jobId} AND locked_by = ${workerId}
  `);
  return "retried";
}

export async function reclaimExpiredLeases(): Promise<number> {
  const db = getDb();
  const res = await db.execute<{ id: string }>(sql`
    UPDATE jobs
    SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'pending' END,
        locked_by = NULL,
        locked_until = NULL,
        last_error = COALESCE(last_error, 'Lease expired'),
        finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END
    WHERE status = 'running' AND locked_until <= now()
    RETURNING id::text
  `);
  return res.rows.length;
}

export async function requeueDeadLetter(jobId: number): Promise<boolean> {
  const db = getDb();
  const res = await db
    .update(jobs)
    .set({
      status: "pending",
      attempts: 0,
      runAt: new Date(),
      lastError: null,
      finishedAt: null,
    })
    .where(and(eq(jobs.id, jobId), eq(jobs.status, "dead")))
    .returning({ id: jobs.id });
  return res.length > 0;
}
