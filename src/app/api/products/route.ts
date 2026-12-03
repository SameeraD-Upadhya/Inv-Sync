import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { products } from "@/server/db/schema";
import { errorResponse } from "@/server/shared/http";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
    const db = getDb();
    const rows = await db.select().from(products).limit(limit);
    return NextResponse.json({ data: rows });
  } catch (err) {
    return errorResponse(err);
  }
}
