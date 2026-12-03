# InvSync

PostgreSQL-only flash-sale inventory reservation & search-synchronization platform built with **Next.js (App Router)**, **TypeScript**, **Drizzle ORM**, and **PostgreSQL 16**.

## Architecture
- **Engine A (Inventory Synchronization):** Inventory mutations → `outbox_events` (same transaction) → PostgreSQL job queue (`FOR UPDATE SKIP LOCKED`, leases, retries, dead letters) → variant-level `search_documents` (PostgreSQL FTS with `GIN` index, coalescing, and `source_version` guard).
- **Engine B (Concurrent Reservation):** Atomic conditional `UPDATE` (`on_hand - reserved >= qty`), TTL holds, simulated payment (`SUCCESS` / `FAILURE` / `TIMEOUT`), expiry sweep, and idempotent APIs.

## Non-Negotiable Invariants
- `I1`: `0 <= reserved <= on_hand`
- `I2`: `reserved = SUM(HELD quantity)`
- `I3`: `on_hand = SUM(stock_movements.delta_on_hand)`
- `I4`: Every reservation reaches at most one terminal state
- `I5`: `search_documents.source_version <= inventory_levels.version`

## Quick Start
```bash
# 1. Start local PostgreSQL
docker compose up -d

# 2. Configure environment
cp .env.example .env.local

# 3. Migrate & seed
npm run db:migrate
npm run db:seed

# 4. Run dev server
npm run dev
```

## Verification & Measured Benchmarks
- **Test Suites (Real PostgreSQL):**
  - `npm run test:unit`: 6/6 passed
  - `npm run test:integration`: 14/14 passed
  - `npm run test:concurrency`: 17/17 passed (including 10,000 concurrent buyers for 100 items → 100 succeeded, 9,900 rejected, 0 oversold)
  - `npm run test:chaos`: 1/1 passed
- **Local Benchmark (`npm run bench` — 1,000 buyers, 100 stock, concurrency=40):**
  - `1610.3 req/s`, `p50=13.8ms`, `p95=103.4ms`, `p99=140.9ms`, `0 oversold`.
