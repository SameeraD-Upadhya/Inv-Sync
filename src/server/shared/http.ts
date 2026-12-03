import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "@/server/shared/errors";

export function errorResponse(err: unknown) {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          details: err.issues,
        },
      },
      { status: 400 }
    );
  }

  if (err instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode }
    );
  }

  // Map Postgres CHECK violation (23514) to 409
  const pgCode = (err as { code?: string } | null)?.code;
  if (pgCode === "23514") {
    return NextResponse.json(
      {
        error: {
          code: "INVARIANT_VIOLATION",
          message: "Operation violates inventory constraints.",
        },
      },
      { status: 409 }
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    },
    { status: 500 }
  );
}
