import { NextResponse } from "next/server";
import { z } from "zod";
import { reconcile } from "@/server/modules/recovery";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  dryRun: z.boolean().optional(),
  repair: z.boolean().optional(),
  limit: z.number().int().min(1).max(20000).optional(),
});

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.ADMIN_TOKEN);
    const body = bodySchema.parse(await req.json().catch(() => ({})));
    const result = await reconcile(body);
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
