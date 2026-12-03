import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { inventoryLevels, products, stockMovements, variants } from "@/server/db/schema";

export async function createTestVariant(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle generic schema variance across callers
  db: NodePgDatabase<any>,
  initialStock: number,
  skuPrefix = "TEST-VAR"
): Promise<{ productId: string; variantId: string; sku: string }> {
  const [prod] = await db
    .insert(products)
    .values({
      title: `Test Product ${skuPrefix}`,
      brand: "TestBrand",
      basePriceCents: 2500,
    })
    .returning({ id: products.id });

  const sku = `${skuPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const [variant] = await db
    .insert(variants)
    .values({
      productId: prod.id,
      sku,
      attributes: { size: "M", color: "Black" },
      priceCents: 2500,
    })
    .returning({ id: variants.id, sku: variants.sku });

  await db.insert(inventoryLevels).values({
    variantId: variant.id,
    onHand: initialStock,
    reserved: 0,
    version: 1,
  });

  await db.insert(stockMovements).values({
    variantId: variant.id,
    kind: "INITIAL",
    deltaOnHand: initialStock,
    deltaReserved: 0,
    resultingVersion: 1,
    reason: "test_setup",
  });

  return { productId: prod.id, variantId: variant.id, sku: variant.sku };
}
