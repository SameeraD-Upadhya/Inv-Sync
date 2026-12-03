import { NextResponse } from "next/server";
import { z } from "zod";
import { createOrder } from "@/server/modules/checkout";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  reservationId: z.string().uuid(),
});

export async function POST(req: Request) {
  try {
    const body = bodySchema.parse(await req.json());
    const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;
    const order = await createOrder({ reservationId: body.reservationId, idempotencyKey });
    return NextResponse.json({ data: order }, { status: order.replayed ? 200 : 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
