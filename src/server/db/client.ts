import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { getConfig } from "@/server/shared/config";

const globalForDb = globalThis as unknown as {
  pgPool: Pool | undefined;
};

export function getPool(): Pool {
  if (!globalForDb.pgPool) {
    const config = getConfig();
    globalForDb.pgPool = new Pool({
      connectionString: config.DATABASE_URL,
      max: config.DB_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalForDb.pgPool;
}

export function getDb() {
  return drizzle(getPool());
}

export type Database = ReturnType<typeof getDb>;
