import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { assertInvariants } from "@/server/modules/inventory";
import { errorResponse } from "@/server/shared/http";

export async function GET() {
  try {
    const db = getDb();

    const invRes = await db.execute<{
      total_variants: string;
      total_on_hand: string;
      total_reserved: string;
    }>(sql`
      SELECT
        COUNT(*)::text AS total_variants,
        COALESCE(SUM(on_hand), 0)::text AS total_on_hand,
        COALESCE(SUM(reserved), 0)::text AS total_reserved
      FROM inventory_levels
    `);

    const jobsRes = await db.execute<{ pending: string; dead: string }>(sql`
      SELECT
        COUNT(*) FILTER (WHERE status = 'pending')::text AS pending,
        COUNT(*) FILTER (WHERE status = 'dead')::text AS dead
      FROM jobs
    `);

    const resRes = await db.execute<{ held: string }>(sql`
      SELECT COUNT(*) FILTER (WHERE status = 'HELD')::text AS held FROM reservations
    `);

    let invariantsOk = true;
    try {
      await assertInvariants(db);
    } catch {
      invariantsOk = false;
    }

    return NextResponse.json({
      data: {
        totalVariants: Number(invRes.rows[0]?.total_variants ?? 0),
        totalOnHand: Number(invRes.rows[0]?.total_on_hand ?? 0),
        totalReserved: Number(invRes.rows[0]?.total_reserved ?? 0),
        heldReservations: Number(resRes.rows[0]?.held ?? 0),
        pendingJobs: Number(jobsRes.rows[0]?.pending ?? 0),
        deadJobs: Number(jobsRes.rows[0]?.dead ?? 0),
        invariantsOk,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
