import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.WORKER_SECRET);
    const db = getDb();

    const labRes = await db.execute<{ id: string }>(sql`
      DELETE FROM lab_attempts
      WHERE created_at < now() - interval '7 days'
      RETURNING id::text
    `);

    const jobsRes = await db.execute<{ id: string }>(sql`
      DELETE FROM jobs
      WHERE status = 'succeeded' AND finished_at < now() - interval '24 hours'
      RETURNING id::text
    `);

    const outboxRes = await db.execute<{ id: string }>(sql`
      DELETE FROM outbox_events
      WHERE relayed_at IS NOT NULL AND relayed_at < now() - interval '7 days'
      RETURNING id::text
    `);

    return NextResponse.json({
      data: {
        purgedLabAttempts: labRes.rows.length,
        purgedSucceededJobs: jobsRes.rows.length,
        purgedRelayedOutbox: outboxRes.rows.length,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
