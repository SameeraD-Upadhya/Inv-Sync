import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { orders, payments, reservations, variants } from "@/server/db/schema";
import { commitStockTx, releaseStockTx } from "@/server/modules/inventory/sql";
import { type Clock, systemClock } from "@/server/shared/clock";
import { AppError, ConflictError, NotFoundError } from "@/server/shared/errors";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  hashRequestBody,
} from "@/server/shared/idempotency";

export type SimulatedOutcome = "SUCCESS" | "FAILURE" | "TIMEOUT";

export interface CreateOrderInput {
  reservationId: string;
  idempotencyKey?: string;
}

export async function createOrder(input: CreateOrderInput) {
  const db = getDb();
  const scope = `checkout:create:${input.reservationId}`;
  const reqHash = hashRequestBody({ reservationId: input.reservationId });

  try {
    return await db.transaction(async (tx) => {
      if (input.idempotencyKey) {
        const claim = await claimIdempotencyKey(tx, scope, input.idempotencyKey, reqHash);
        if (claim.kind === "replay") {
          return { ...(claim.body as typeof orders.$inferSelect), replayed: true };
        }
        if (claim.kind === "in_progress") {
          throw new ConflictError("IDEMPOTENCY_IN_PROGRESS", "Request is currently in progress.");
        }
      }

      const [res] = await tx
        .select()
        .from(reservations)
        .where(eq(reservations.id, input.reservationId))
        .limit(1);

      if (!res) {
        throw new NotFoundError(`Reservation ${input.reservationId} not found`);
      }
      if (res.status !== "HELD") {
        throw new ConflictError("INVALID_STATE", `Reservation is in state ${res.status}`, {
          currentState: res.status,
        });
      }

      const [variant] = await tx
        .select({ priceCents: variants.priceCents })
        .from(variants)
        .where(eq(variants.id, res.variantId))
        .limit(1);

      const amountCents = (variant?.priceCents ?? 0) * res.quantity;

      const [order] = await tx
        .insert(orders)
        .values({
          reservationId: input.reservationId,
          status: "CREATED",
          amountCents,
        })
        .returning();

      if (input.idempotencyKey) {
        await completeIdempotencyKey(tx, scope, input.idempotencyKey, 201, order);
      }

      return { ...order, replayed: false };
    });
  } catch (err) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } } | null)?.code ??
      (err as { cause?: { code?: string } } | null)?.cause?.code;
    if (pgCode === "23505") {
      throw new ConflictError(
        "ORDER_ALREADY_EXISTS",
        `An order already exists for reservation ${input.reservationId}`
      );
    }
    throw err;
  }
}

export interface PayOrderInput {
  orderId: string;
  simulateOutcome?: SimulatedOutcome;
  simulatedLatencyMs?: number;
  idempotencyKey?: string;
  clock?: Clock;
}

export async function payOrder(input: PayOrderInput) {
  const outcome: SimulatedOutcome = input.simulateOutcome ?? "SUCCESS";
  const latencyMs = input.simulatedLatencyMs ?? 0;
  const clock = input.clock ?? systemClock;

  // Payment simulator latency MUST happen outside any DB transaction
  if (latencyMs > 0) {
    await new Promise((r) => setTimeout(r, latencyMs));
  }

  const db = getDb();
  const scope = `orders:pay:${input.orderId}`;
  const reqHash = hashRequestBody({ orderId: input.orderId, outcome });

  return db.transaction(async (tx) => {
    if (input.idempotencyKey) {
      const claim = await claimIdempotencyKey(tx, scope, input.idempotencyKey, reqHash);
      if (claim.kind === "replay") {
        return { ...(claim.body as Record<string, unknown>), replayed: true };
      }
      if (claim.kind === "in_progress") {
        throw new ConflictError("IDEMPOTENCY_IN_PROGRESS", "Request is currently in progress.");
      }
    }

    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, input.orderId))
      .for("update")
      .limit(1);

    if (!order) {
      throw new NotFoundError(`Order ${input.orderId} not found`);
    }

    if (!["CREATED", "PAYMENT_PENDING", "PAYMENT_FAILED"].includes(order.status)) {
      throw new ConflictError("INVALID_STATE", `Order is in state ${order.status}`, {
        currentState: order.status,
      });
    }

    if (outcome === "TIMEOUT") {
      await tx.insert(payments).values({
        orderId: order.id,
        outcome: "TIMEOUT",
        simulatedLatencyMs: latencyMs,
      });
      await tx
        .update(orders)
        .set({ status: "PAYMENT_PENDING", updatedAt: clock.now() })
        .where(eq(orders.id, order.id));

      throw new AppError("PAYMENT_TIMEOUT", "Simulated payment gateway timeout", 504);
    }

    if (outcome === "FAILURE") {
      await tx.insert(payments).values({
        orderId: order.id,
        outcome: "FAILURE",
        simulatedLatencyMs: latencyMs,
      });

      const [failedOrder] = await tx
        .update(orders)
        .set({ status: "PAYMENT_FAILED", updatedAt: clock.now() })
        .where(eq(orders.id, order.id))
        .returning();

      // Release reservation if still HELD
      const [releasedRes] = await tx
        .update(reservations)
        .set({ status: "RELEASED", resolvedAt: clock.now() })
        .where(and(eq(reservations.id, order.reservationId), eq(reservations.status, "HELD")))
        .returning();

      if (releasedRes) {
        await releaseStockTx(tx, releasedRes.variantId, releasedRes.quantity, releasedRes.id, "RELEASE");
      }

      const result = { order: failedOrder, simulated: true, outcome: "FAILURE" };
      if (input.idempotencyKey) {
        await completeIdempotencyKey(tx, scope, input.idempotencyKey, 200, result);
      }
      return result;
    }

    // SUCCESS path: CAS reservation HELD -> CONFIRMED with expires_at > now()
    const now = clock.now();
    const [confirmedRes] = await tx
      .update(reservations)
      .set({ status: "CONFIRMED", resolvedAt: now })
      .where(
        and(
          eq(reservations.id, order.reservationId),
          eq(reservations.status, "HELD"),
          gt(reservations.expiresAt, now)
        )
      )
      .returning();

    await tx.insert(payments).values({
      orderId: order.id,
      outcome: "SUCCESS",
      simulatedLatencyMs: latencyMs,
    });

    if (!confirmedRes) {
      // Reservation expired or was released/cancelled before payment completed -> REFUND_REQUIRED
      const [refundOrder] = await tx
        .update(orders)
        .set({ status: "REFUND_REQUIRED", updatedAt: now })
        .where(eq(orders.id, order.id))
        .returning();

      const result = { order: refundOrder, simulated: true, outcome: "REFUND_REQUIRED" };
      if (input.idempotencyKey) {
        await completeIdempotencyKey(tx, scope, input.idempotencyKey, 200, result);
      }
      return result;
    }

    await commitStockTx(
      tx,
      confirmedRes.variantId,
      confirmedRes.quantity,
      confirmedRes.id,
      order.id
    );

    const [paidOrder] = await tx
      .update(orders)
      .set({ status: "PAID", updatedAt: now })
      .where(eq(orders.id, order.id))
      .returning();

    const result = { order: paidOrder, simulated: true, outcome: "SUCCESS" };
    if (input.idempotencyKey) {
      await completeIdempotencyKey(tx, scope, input.idempotencyKey, 200, result);
    }
    return result;
  });
}

export async function cancelOrder(orderId: string, clock: Clock = systemClock) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const now = clock.now();
    const [cancelled] = await tx
      .update(orders)
      .set({ status: "CANCELLED", updatedAt: now })
      .where(
        and(
          eq(orders.id, orderId),
          inArray(orders.status, ["CREATED", "PAYMENT_PENDING", "PAYMENT_FAILED"])
        )
      )
      .returning();

    if (!cancelled) {
      const [existing] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!existing) {
        throw new NotFoundError(`Order ${orderId} not found`);
      }
      throw new ConflictError("INVALID_STATE", `Cannot cancel order in state ${existing.status}`, {
        currentState: existing.status,
      });
    }

    const [releasedRes] = await tx
      .update(reservations)
      .set({ status: "RELEASED", resolvedAt: now })
      .where(and(eq(reservations.id, cancelled.reservationId), eq(reservations.status, "HELD")))
      .returning();

    if (releasedRes) {
      await releaseStockTx(tx, releasedRes.variantId, releasedRes.quantity, releasedRes.id, "RELEASE");
    }

    return cancelled;
  });
}

export async function refundOrder(orderId: string, clock: Clock = systemClock) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const now = clock.now();
    const [refunded] = await tx
      .update(orders)
      .set({ status: "REFUNDED", updatedAt: now })
      .where(and(eq(orders.id, orderId), eq(orders.status, "REFUND_REQUIRED")))
      .returning();

    if (!refunded) {
      const [existing] = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!existing) {
        throw new NotFoundError(`Order ${orderId} not found`);
      }
      throw new ConflictError("INVALID_STATE", `Order is in state ${existing.status}`, {
        currentState: existing.status,
      });
    }

    await tx.insert(payments).values({
      orderId: refunded.id,
      outcome: "REFUND",
      simulatedLatencyMs: 0,
    });

    return refunded;
  });
}

export async function getOrder(orderId: string) {
  const db = getDb();
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!row) {
    throw new NotFoundError(`Order ${orderId} not found`);
  }
  return row;
}

export async function listOrders(limit = 50) {
  const db = getDb();
  return db.select().from(orders).orderBy(desc(orders.createdAt)).limit(limit);
}
