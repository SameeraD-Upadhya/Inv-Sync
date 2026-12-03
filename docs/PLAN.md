# InvSync Implementation Plan (Ponytail Philosophy)

**Philosophy (`ponytail.md`):** Correctness > Specification Fidelity > Simplicity > Maintainability > Performance > Elegance.
- Smallest correct diff, YAGNI, no speculative abstractions, no duplicate logic.
- Read each spec once per phase; do not re-read unchanged files.
- Real PostgreSQL for all integration/concurrency/chaos tests; never fabricate results.

## Phase Roadmap & Status

| Phase | Name | Status | Key Deliverable |
|---|---|---|---|
| 00 | Repository Inspection & Planning | **Done** | Skill inventory, `docs/PLAN.md`, tracking init |
| 01 | Project Foundation | **Done** | Next.js, Drizzle, Zod, Vitest, Docker Postgres, `/api/health` |
| 02 | Database & Schema | **Done** | 14 tables, migrations, FTS GIN, `seed.ts`, constraint tests |
| 03 | Core Inventory Engine | **Next** | `adjustStock`, `restock`, `assertInvariants`, `stock_movements` + outbox |
| 04 | Concurrent Reservation Engine | Pending | Atomic conditional `UPDATE`, TTL holds, 100-buyer concurrency proof |
| 05 | Checkout & Payment Simulation | Pending | Idempotent checkout, simulated payment outcomes, expiry sweep |
| 06 | Transactional Outbox & Queue | Pending | Outbox relay, `FOR UPDATE SKIP LOCKED` worker, leases, retries, DLQ |
| 07 | Search Synchronization Engine | Pending | Variant-level Postgres FTS projection, coalescing, version guard |
| 08 | Recovery & Reconciliation | Pending | Drift detection, repair, ledger replay, `reconciliation_runs` |
| 09 | Frontend Design & Foundation | Pending | Design tokens, layout shell, navigation, shared UI components |
| 10 | Dashboard & Monitoring | Pending | Inventory, queue, outbox, lag metrics, Recharts |
| 11 | Flash Sale Simulation | Pending | Interactive 100/1k/10k buyer flash-sale runner + live results |
| 12 | Chaos Engineering Lab | Pending | Simulated failures, lease expiry, crash recovery |
| 13 | Performance & Load Testing | Pending | `k6` scripts, p50/p95/p99 latency & throughput benchmarks |
| 14 | Deployment & Configuration | Pending | Vercel + Neon setup, retention purge job, platform verification |
| 15 | Final Audit & Optimization | Pending | Security, invariant, and code-quality audit |
| 16 | Final Acceptance & Docs | Pending | Final acceptance checklist, README, portfolio summary |

## Non-Negotiable Invariants
- `I1`: `0 <= reserved <= on_hand`
- `I2`: `reserved = SUM(HELD qty)`
- `I3`: Confirmed sales never exceed stock supplied
- `I4`: A reservation reaches exactly one terminal state
- `I5`: Projection `source_version` never decreases
