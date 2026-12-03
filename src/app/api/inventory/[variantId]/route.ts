import { NextResponse } from "next/server";
import { z } from "zod";
import { getInventory } from "@/server/modules/inventory";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ variantId: z.string().uuid() });

export async function GET(
  _req: Request,
  context: { params: Promise<{ variantId: string }> }
) {
  try {
    const { variantId } = paramsSchema.parse(await context.params);
    const inv = await getInventory(variantId);
    return NextResponse.json({ data: inv });
  } catch (err) {
    return errorResponse(err);
  }
}
