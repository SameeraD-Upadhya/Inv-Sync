import { NextResponse } from "next/server";
import { z } from "zod";
import { findVariantById } from "@/server/db/repositories/catalog.repo";
import { NotFoundError } from "@/server/shared/errors";
import { errorResponse } from "@/server/shared/http";

const paramsSchema = z.object({ id: z.string().uuid() });

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = paramsSchema.parse(await context.params);
    const variant = await findVariantById(id);
    if (!variant) {
      throw new NotFoundError(`Variant ${id} not found`);
    }
    return NextResponse.json({ data: variant });
  } catch (err) {
    return errorResponse(err);
  }
}
