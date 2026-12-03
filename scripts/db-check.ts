import dotenv from "dotenv";
import { Pool } from "pg";

dotenv.config({ path: ".env.local" });
dotenv.config();

const EXPECTED_TABLES = [
  "products",
  "variants",
  "inventory_levels",
  "stock_movements",
  "reservations",
  "orders",
  "payments",
  "idempotency_keys",
  "outbox_events",
  "jobs",
  "search_documents",
  "reconciliation_runs",
  "lab_runs",
  "lab_attempts",
];

const EXPECTED_INDEXES = [
  "reservations_expiry_idx",
  "jobs_pending_dedup_idx",
  "jobs_claim_idx",
  "jobs_lease_idx",
  "outbox_unrelayed_idx",
  "search_documents_fts_idx",
];

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error("ERROR: DIRECT_DATABASE_URL or DATABASE_URL must be set.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 10_000 });
  const client = await pool.connect();

  try {
    const versionRes = await client.query<{ version: string }>("SELECT version()");
    console.log("PostgreSQL version:", versionRes.rows[0]?.version);

    // Transaction + row-lock check
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE _db_check_tmp (id INT PRIMARY KEY, qty INT NOT NULL) ON COMMIT DROP");
    await client.query("INSERT INTO _db_check_tmp (id, qty) VALUES (1, 10)");
    const lockRes = await client.query<{ id: number; qty: number }>(
      "SELECT id, qty FROM _db_check_tmp WHERE id = 1 FOR UPDATE"
    );
    if (lockRes.rows[0]?.qty !== 10) {
      throw new Error("Unexpected row-lock result");
    }
    await client.query("COMMIT");
    console.log("Transaction & row-lock check: OK");

    // Verify all 14 tables exist
    const tablesRes = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
    );
    const presentTables = new Set(tablesRes.rows.map((r) => r.tablename));
    const missingTables = EXPECTED_TABLES.filter((t) => !presentTables.has(t));
    if (missingTables.length > 0) {
      throw new Error(`Missing tables: ${missingTables.join(", ")}`);
    }
    console.log(`Tables check (${EXPECTED_TABLES.length}/${EXPECTED_TABLES.length}): OK`);

    // Verify key indexes exist
    const idxRes = await client.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'"
    );
    const presentIdx = new Set(idxRes.rows.map((r) => r.indexname));
    const missingIdx = EXPECTED_INDEXES.filter((i) => !presentIdx.has(i));
    if (missingIdx.length > 0) {
      throw new Error(`Missing indexes: ${missingIdx.join(", ")}`);
    }
    console.log(`Indexes check (${EXPECTED_INDEXES.length}/${EXPECTED_INDEXES.length}): OK`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("db:check failed:", err);
  process.exit(1);
});
