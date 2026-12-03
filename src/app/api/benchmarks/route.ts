import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { labRuns } from "@/server/db/schema";
import { errorResponse } from "@/server/shared/http";

export async function GET() {
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(labRuns)
      .where(eq(labRuns.kind, "perf"))
      .orderBy(desc(labRuns.startedAt))
      .limit(20);
    return NextResponse.json({ data: rows });
  } catch (err) {
    return errorResponse(err);
  }
}
