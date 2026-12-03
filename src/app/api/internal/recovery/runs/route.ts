import { NextResponse } from "next/server";
import { listReconciliationRuns } from "@/server/modules/recovery";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

export async function GET(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.ADMIN_TOKEN);
    const runs = await listReconciliationRuns(20);
    return NextResponse.json({ data: runs });
  } catch (err) {
    return errorResponse(err);
  }
}
