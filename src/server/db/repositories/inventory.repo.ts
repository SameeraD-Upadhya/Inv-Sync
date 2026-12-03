import { desc, eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { inventoryLevels, stockMovements } from "@/server/db/schema";

export async function findInventoryByVariantId(variantId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(inventoryLevels)
    .where(eq(inventoryLevels.variantId, variantId))
    .limit(1);
  return rows[0] ?? null;
}

export async function listRecentMovementsByVariant(variantId: string, limit = 50) {
  const db = getDb();
  return db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.variantId, variantId))
    .orderBy(desc(stockMovements.id))
    .limit(limit);
}
