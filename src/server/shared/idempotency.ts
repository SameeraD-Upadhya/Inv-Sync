import { createHash } from "crypto";
import { and, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { idempotencyKeys } from "@/server/db/schema";
import { ConflictError } from "@/server/shared/errors";

export function hashRequestBody(body: unknown): string {
  return createHash("sha256").update(JSON.stringify(body ?? {})).digest("hex");
}

export type IdempotencyClaimResult =
  | { kind: "claimed" }
  | { kind: "replay"; status: number; body: unknown }
  | { kind: "in_progress" };

export async function claimIdempotencyKey(
  tx: NodePgDatabase<Record<string, never>>,
  scope: string,
  key: string,
  requestHash: string
): Promise<IdempotencyClaimResult> {
  const inserted = await tx
    .insert(idempotencyKeys)
    .values({
      scope,
      key,
      requestHash,
      status: "IN_PROGRESS",
      lockedUntil: new Date(Date.now() + 30_000),
    })
    .onConflictDoNothing()
    .returning({ scope: idempotencyKeys.scope });

  if (inserted.length > 0) {
    return { kind: "claimed" };
  }

  const [existing] = await tx
    .select()
    .from(idempotencyKeys)
    .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)))
    .limit(1);

  if (!existing) {
    return { kind: "in_progress" };
  }

  if (existing.requestHash !== requestHash) {
    throw new ConflictError(
      "IDEMPOTENCY_KEY_REUSED",
      "Idempotency-Key was already used with a different request payload."
    );
  }

  if (existing.status === "COMPLETED") {
    return {
      kind: "replay",
      status: existing.responseStatus ?? 200,
      body: existing.responseBody,
    };
  }

  return { kind: "in_progress" };
}

export async function completeIdempotencyKey(
  tx: NodePgDatabase<Record<string, never>>,
  scope: string,
  key: string,
  responseStatus: number,
  responseBody: unknown
) {
  await tx
    .update(idempotencyKeys)
    .set({
      status: "COMPLETED",
      responseStatus,
      responseBody,
      lockedUntil: null,
    })
    .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)));
}
