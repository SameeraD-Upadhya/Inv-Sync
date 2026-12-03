import dotenv from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inventoryLevels, orders, stockMovements } from "@/server/db/schema";
import { cancelOrder, createOrder, payOrder, refundOrder } from "@/server/modules/checkout";
import { assertInvariants } from "@/server/modules/inventory";
import { expireDueReservations, reserve } from "@/server/modules/reservations";
import { assertSafeTestDatabaseUrl } from "@/server/shared/config";
import { createTestVariant } from "../helpers/inventory-test-helper";

dotenv.config({ path: ".env.local" });
dotenv.config();

let pool: Pool;
let db: ReturnType<typeof drizzle>;

beforeAll(async () => {
  const testUrl = assertSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = testUrl;
  process.env.DB_POOL_MAX = "30";
  pool = new Pool({ connectionString: testUrl, max: 30 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(async () => {
  if (pool) {
    await pool.end();
  }
});

describe("Checkout & Payment Simulation (real PostgreSQL)", () => {
  it("T04: duplicate checkout is idempotent with key and rejects second order without key", async () => {
    const { variantId } = await createTestVariant(db, 5, "T04");
    const res = await reserve({ variantId, buyerId: "b-t04", quantity: 1 });
    const key = `chk-${Date.now()}`;

    const o1 = await createOrder({ reservationId: res.id, idempotencyKey: key });
    const o2 = await createOrder({ reservationId: res.id, idempotencyKey: key });
    expect(o2.id).toBe(o1.id);
    expect(o2.replayed).toBe(true);

    await expect(createOrder({ reservationId: res.id })).rejects.toThrow(/already exists/);
    await assertInvariants(db);
  });

  it("T06: payment SUCCESS commits stock and records COMMIT movement", async () => {
    const { variantId } = await createTestVariant(db, 5, "T06");
    const res = await reserve({ variantId, buyerId: "b-t06", quantity: 2 });
    const order = await createOrder({ reservationId: res.id });

    const paid = await payOrder({ orderId: order.id, simulateOutcome: "SUCCESS" });
    expect((paid as { order: { status: string } }).order.status).toBe("PAID");

    const [inv] = await db
      .select()
      .from(inventoryLevels)
      .where(eq(inventoryLevels.variantId, variantId));
    expect(inv.onHand).toBe(3);
    expect(inv.reserved).toBe(0);

    const movs = await db
      .select()
      .from(stockMovements)
      .where(eq(stockMovements.orderId, order.id));
    expect(movs).toHaveLength(1);
    expect(movs[0]?.kind).toBe("COMMIT");

    await assertInvariants(db);
  });

  it("T07: payment FAILURE releases stock; TIMEOUT allows retry to PAID", async () => {
    const { variantId } = await createTestVariant(db, 5, "T07");
    const r1 = await reserve({ variantId, buyerId: "b-fail", quantity: 1 });
    const o1 = await createOrder({ reservationId: r1.id });
    const failRes = await payOrder({ orderId: o1.id, simulateOutcome: "FAILURE" });
    expect((failRes as { order: { status: string } }).order.status).toBe("PAYMENT_FAILED");

    const r2 = await reserve({ variantId, buyerId: "b-to", quantity: 1 });
    const o2 = await createOrder({ reservationId: r2.id });
    await expect(payOrder({ orderId: o2.id, simulateOutcome: "TIMEOUT" })).rejects.toThrow(
      /timeout/
    );
    const retryRes = await payOrder({ orderId: o2.id, simulateOutcome: "SUCCESS" });
    expect((retryRes as { order: { status: string } }).order.status).toBe("PAID");

    await assertInvariants(db);
  });

  it("T09: payment vs expiry race (50 concurrent iterations) -> PAID or REFUND_REQUIRED -> REFUNDED", async () => {
    const { variantId } = await createTestVariant(db, 50, "T09");
    const t0 = new Date(Date.now() - 120_000);
    const orderIds: string[] = [];

    for (let i = 0; i < 50; i++) {
      const r = await reserve({
        variantId,
        buyerId: `t09-${i}`,
        quantity: 1,
        ttlSeconds: 60,
        clock: { now: () => t0 },
      });
      const o = await createOrder({ reservationId: r.id });
      orderIds.push(o.id);
    }

    const t1 = new Date(Date.now() - 10_000);
    await Promise.all([
      ...orderIds.map((id) =>
        payOrder({ orderId: id, simulateOutcome: "SUCCESS", clock: { now: () => t1 } }).catch(
          () => null
        )
      ),
      expireDueReservations(1000, { now: () => t1 }),
    ]);

    for (const id of orderIds) {
      const [o] = await db.select().from(orders).where(eq(orders.id, id));
      expect(["PAID", "REFUND_REQUIRED"]).toContain(o.status);
      if (o.status === "REFUND_REQUIRED") {
        const refunded = await refundOrder(o.id);
        expect(refunded.status).toBe("REFUNDED");
      }
    }

    await assertInvariants(db);
  }, 30_000);

  it("pay vs cancel race & double-pay race preserve invariants", async () => {
    const { variantId } = await createTestVariant(db, 10, "PAY-RACE");
    const r1 = await reserve({ variantId, buyerId: "b-pc", quantity: 1 });
    const o1 = await createOrder({ reservationId: r1.id });

    await Promise.all([
      payOrder({ orderId: o1.id, simulateOutcome: "SUCCESS" }).catch(() => null),
      cancelOrder(o1.id).catch(() => null),
    ]);

    const [finalO1] = await db.select().from(orders).where(eq(orders.id, o1.id));
    expect(["PAID", "CANCELLED", "REFUND_REQUIRED"]).toContain(finalO1.status);

    // Double pay
    const r2 = await reserve({ variantId, buyerId: "b-dp", quantity: 1 });
    const o2 = await createOrder({ reservationId: r2.id });
    const dpResults = await Promise.allSettled([
      payOrder({ orderId: o2.id, simulateOutcome: "SUCCESS" }),
      payOrder({ orderId: o2.id, simulateOutcome: "SUCCESS" }),
    ]);
    const fulfilled = dpResults.filter((r) => r.status === "fulfilled");
    expect(fulfilled.length).toBe(1);

    await assertInvariants(db);
  });
});
