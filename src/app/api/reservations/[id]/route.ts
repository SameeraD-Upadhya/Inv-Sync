import { NextResponse } from "next/server";
import { z } from "zod";
import { getReservation } from "@/server/modules/reservations";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ id: z.string().uuid() });

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = paramsSchema.parse(await context.params);
    const row = await getReservation(id);
    return NextResponse.json({ data: row });
  } catch (err) {
    return errorResponse(err);
  }
}
