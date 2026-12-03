import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelOrder } from "@/server/modules/checkout";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ id: z.string().uuid() });

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = paramsSchema.parse(await context.params);
    const order = await cancelOrder(id);
    return NextResponse.json({ data: order });
  } catch (err) {
    return errorResponse(err);
  }
}
