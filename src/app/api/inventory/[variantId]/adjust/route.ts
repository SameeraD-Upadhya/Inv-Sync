import { NextResponse } from "next/server";
import { z } from "zod";
import { adjustStock } from "@/server/modules/inventory";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ variantId: z.string().uuid() });
const bodySchema = z.object({
  delta: z.number().int().refine((n) => n !== 0, "delta must be non-zero"),
  reason: z.string().max(200).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ variantId: string }> }
) {
  try {
    const { variantId } = paramsSchema.parse(await context.params);
    const body = bodySchema.parse(await req.json());
    const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;
    const result = await adjustStock({
      variantId,
      delta: body.delta,
      reason: body.reason,
      idempotencyKey,
    });
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
