import { NextResponse } from "next/server";
import { z } from "zod";
import { replayOutboxRange } from "@/server/modules/recovery";
import { assertBearerSecret } from "@/server/shared/auth";
import { getConfig } from "@/server/shared/config";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  fromOutboxId: z.number().int().min(1),
  toOutboxId: z.number().int().min(1),
});

export async function POST(req: Request) {
  try {
    const config = getConfig();
    assertBearerSecret(req.headers.get("authorization"), config.ADMIN_TOKEN);
    const body = bodySchema.parse(await req.json());
    const result = await replayOutboxRange(body.fromOutboxId, body.toOutboxId);
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
