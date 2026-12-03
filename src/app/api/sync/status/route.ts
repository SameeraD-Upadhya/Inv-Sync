import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { errorResponse } from "@/server/shared/http";

export async function GET() {
  try {
    const db = getDb();
    const countsRes = await db.execute<{ status: string; cnt: string }>(sql`
      SELECT status, COUNT(*)::text AS cnt
      FROM jobs
      GROUP BY status
    `);

    const oldestRes = await db.execute<{ age_seconds: string | null }>(sql`
      SELECT EXTRACT(EPOCH FROM (now() - MIN(enqueued_at)))::text AS age_seconds
      FROM jobs
      WHERE status = 'pending'
    `);

    const lagRes = await db.execute<{ p50: string | null; p95: string | null; p99: string | null }>(sql`
      SELECT
        (PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (finished_at - enqueued_at)) * 1000))::text AS p50,
        (PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (finished_at - enqueued_at)) * 1000))::text AS p95,
        (PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (finished_at - enqueued_at)) * 1000))::text AS p99
      FROM (
        SELECT finished_at, enqueued_at
        FROM jobs
        WHERE status = 'succeeded' AND finished_at IS NOT NULL
        ORDER BY finished_at DESC
        LIMIT 1000
      ) recent
    `);

    const byStatus: Record<string, number> = {
      pending: 0,
      running: 0,
      succeeded: 0,
      dead: 0,
    };
    for (const row of countsRes.rows) {
      byStatus[row.status] = Number(row.cnt);
    }

    return NextResponse.json({
      data: {
        queueDepth: byStatus,
        oldestPendingAgeSeconds: oldestRes.rows[0]?.age_seconds
          ? Number(oldestRes.rows[0].age_seconds)
          : 0,
        lagMs: {
          p50: lagRes.rows[0]?.p50 ? Number(Number(lagRes.rows[0].p50).toFixed(1)) : 0,
          p95: lagRes.rows[0]?.p95 ? Number(Number(lagRes.rows[0].p95).toFixed(1)) : 0,
          p99: lagRes.rows[0]?.p99 ? Number(Number(lagRes.rows[0].p99).toFixed(1)) : 0,
        },
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
