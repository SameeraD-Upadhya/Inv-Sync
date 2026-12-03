import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { outboxEvents } from "@/server/db/schema";

export type OutboxEventInput = {
  eventType: "inventory.changed" | "catalog.changed" | "price.changed";
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  payload?: Record<string, unknown>;
};

export async function appendOutbox(
  tx: NodePgDatabase<Record<string, never>>,
  event: OutboxEventInput
) {
  const [row] = await tx
    .insert(outboxEvents)
    .values({
      eventType: event.eventType,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      aggregateVersion: event.aggregateVersion,
      payload: event.payload ?? {},
    })
    .returning();
  return row;
}
