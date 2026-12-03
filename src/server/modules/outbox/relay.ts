import { sql } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { enqueueJob } from "@/server/modules/queue";

export interface RelayResult {
  relayedCount: number;
  enqueuedCount: number;
}

/**
 * Relays a batch of unrelayed outbox_events into the jobs table using FOR UPDATE SKIP LOCKED
 * in a single transaction, coalescing per-variant SYNC_VARIANT jobs via dedup_key.
 */
export async function relayOutboxBatch(batchSize = 100): Promise<RelayResult> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const events = await tx.execute<{
      id: string;
      event_type: string;
      aggregate_type: string;
      aggregate_id: string;
      aggregate_version: string;
      payload: Record<string, unknown>;
    }>(sql`
      SELECT id::text, event_type, aggregate_type, aggregate_id, aggregate_version::text, payload
      FROM outbox_events
      WHERE relayed_at IS NULL
      ORDER BY id ASC
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    `);

    if (events.rows.length === 0) {
      return { relayedCount: 0, enqueuedCount: 0 };
    }

    let enqueuedCount = 0;
    const ids: number[] = [];
    const byVariant = new Map<string, { version: number; eventType: string }>();

    for (const ev of events.rows) {
      ids.push(Number(ev.id));
      const existing = byVariant.get(ev.aggregate_id);
      const ver = Number(ev.aggregate_version);
      if (!existing || ver > existing.version) {
        byVariant.set(ev.aggregate_id, { version: ver, eventType: ev.event_type });
      }
    }

    // Sort by aggregate_id to prevent deadlocks on jobs_pending_dedup_idx across concurrent relays
    const sortedVariants = Array.from(byVariant.entries()).sort(([a], [b]) => a.localeCompare(b));
    for (const [variantId, info] of sortedVariants) {
      const jobId = await enqueueJob(
        {
          type: "SYNC_VARIANT",
          payload: {
            variantId,
            sourceVersion: info.version,
            eventType: info.eventType,
          },
          dedupKey: `sync:${variantId}`,
        },
        tx
      );
      if (jobId !== null) {
        enqueuedCount += 1;
      }
    }

    const idsJson = JSON.stringify(ids);
    await tx.execute(sql`
      UPDATE outbox_events
      SET relayed_at = now()
      WHERE id IN (SELECT value::bigint FROM jsonb_array_elements_text(${idsJson}::jsonb))
    `);

    return { relayedCount: events.rows.length, enqueuedCount };
  });
}
