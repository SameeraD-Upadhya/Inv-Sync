import { NextResponse } from "next/server";
import { z } from "zod";
import { listReservations, reserve } from "@/server/modules/reservations";
import { errorResponse } from "@/server/shared/http";

const createSchema = z.object({
  variantId: z.string().uuid(),
  buyerId: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(10),
});

export async function POST(req: Request) {
  try {
    const body = createSchema.parse(await req.json());
    const idempotencyKey = req.headers.get("Idempotency-Key") ?? undefined;
    const result = await reserve({
      variantId: body.variantId,
      buyerId: body.buyerId,
      quantity: body.quantity,
      idempotencyKey,
    });
    return NextResponse.json({ data: result }, { status: result.replayed ? 200 : 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
    const rows = await listReservations(limit);
    return NextResponse.json({ data: rows });
  } catch (err) {
    return errorResponse(err);
  }
}
