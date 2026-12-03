import { timingSafeEqual } from "crypto";
import { AppError } from "@/server/shared/errors";

export function assertBearerSecret(authHeader: string | null, expectedSecret: string): void {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError("UNAUTHORIZED", "Missing or invalid Authorization header", 401);
  }
  const token = authHeader.slice("Bearer ".length);
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError("UNAUTHORIZED", "Invalid bearer token", 401);
  }
}
