import { NextResponse } from "next/server";
import { z } from "zod";
import { payOrder } from "@/server/modules/checkout";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ id: z.string().uuid() });
const bodySchema = z.object({
  simulateOutcome: z.enum(["SUCCESS", "FAILURE", "TIMEOUT"]).optional(),
  simulatedLatencyMs: z.number().int().min(0).max(5000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = paramsSchema.parse(await context.params);
    const body = bodySchema.parse(await req.json().catch(() => ({})));
    const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;
    const result = await payOrder({
      orderId: id,
      simulateOutcome: body.simulateOutcome,
      simulatedLatencyMs: body.simulatedLatencyMs,
      idempotencyKey,
    });
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
