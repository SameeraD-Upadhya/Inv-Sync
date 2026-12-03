import { NextResponse } from "next/server";
import { reclaimLeases } from "@/server/modules/recovery";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.ADMIN_TOKEN);
    const result = await reclaimLeases();
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
