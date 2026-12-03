import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DIRECT_DATABASE_URL or DATABASE_URL must be set.");
    process.exit(1);
  }

  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  const dbName = parsed.pathname.replace(/^\//, "");
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (!isLocal && process.env.ALLOW_DESTRUCTIVE_DB !== "true") {
    console.error(`REFUSING reset-dev on non-local host "${host}" without ALLOW_DESTRUCTIVE_DB=true.`);
    process.exit(1);
  }

  console.log(`Resetting database "${dbName}" on host "${host}"...`);
  const pool = new Pool({ connectionString: url, max: 2 });
  try {
    await pool.query(
      `TRUNCATE TABLE lab_attempts, lab_runs, reconciliation_runs, search_documents, jobs, outbox_events, idempotency_keys, payments, orders, reservations, stock_movements, inventory_levels, variants, products RESTART IDENTITY CASCADE`
    );
    console.log("Reset complete.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("reset-dev failed:", err);
  process.exit(1);
});
