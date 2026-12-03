import { NextResponse } from "next/server";
import { expireDueReservations } from "@/server/modules/reservations";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.WORKER_SECRET);
    const result = await expireDueReservations(config.WORKER_BATCH_SIZE);
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
