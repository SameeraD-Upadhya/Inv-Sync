import { NextResponse } from "next/server";
import { listOrders } from "@/server/modules/checkout";
import { errorResponse } from "@/server/shared/http";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
    const rows = await listOrders(limit);
    return NextResponse.json({ data: rows });
  } catch (err) {
    return errorResponse(err);
  }
}
