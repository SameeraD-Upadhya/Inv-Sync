import { NextResponse } from "next/server";
import { z } from "zod";
import { searchIndex } from "@/server/modules/search";
import { errorResponse } from "@/server/shared/http";

const querySchema = z.object({
  q: z.string().max(200).optional(),
  inStock: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  minPriceCents: z.coerce.number().int().min(0).optional(),
  maxPriceCents: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().uuid().optional(),
});

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const params = querySchema.parse(Object.fromEntries(url.searchParams.entries()));
    const result = await searchIndex.query(params);
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
