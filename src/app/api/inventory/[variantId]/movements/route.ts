import { NextResponse } from "next/server";
import { z } from "zod";
import { listMovements } from "@/server/modules/inventory";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ variantId: z.string().uuid() });

export async function GET(
  req: Request,
  context: { params: Promise<{ variantId: string }> }
) {
  try {
    const { variantId } = paramsSchema.parse(await context.params);
    const url = new URL(req.url);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);
    const movements = await listMovements(variantId, limit);
    return NextResponse.json({ data: movements });
  } catch (err) {
    return errorResponse(err);
  }
}
