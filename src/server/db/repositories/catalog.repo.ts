import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { products, variants } from "@/server/db/schema";

export async function findProductById(productId: string) {
  const db = getDb();
  const rows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  return rows[0] ?? null;
}

export async function findVariantById(variantId: string) {
  const db = getDb();
  const rows = await db.select().from(variants).where(eq(variants.id, variantId)).limit(1);
  return rows[0] ?? null;
}

export async function findVariantBySku(sku: string) {
  const db = getDb();
  const rows = await db.select().from(variants).where(eq(variants.sku, sku)).limit(1);
  return rows[0] ?? null;
}

export async function listVariantsByProduct(productId: string) {
  const db = getDb();
  return db.select().from(variants).where(eq(variants.productId, productId));
}
