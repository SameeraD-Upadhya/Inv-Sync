import { NextResponse } from "next/server";
import { z } from "zod";
import { bulkAdjust } from "@/server/modules/inventory";
import { errorResponse } from "@/server/shared/http";

const bodySchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        delta: z.number().int().refine((n) => n !== 0, "delta must be non-zero"),
      })
    )
    .min(1)
    .max(5000),
  reason: z.string().max(200).optional(),
});

export async function POST(req: Request) {
  try {
    const body = bodySchema.parse(await req.json());
    const result = await bulkAdjust(body.items, body.reason);
    return NextResponse.json({ data: result });
  } catch (err) {
    return errorResponse(err);
  }
}
