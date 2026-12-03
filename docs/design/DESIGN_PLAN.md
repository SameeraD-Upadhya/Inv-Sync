# InvSync Design Plan (Phase 09)

> **Skill Note:** `PT-UIUX` was not found in the workspace. Applied `ALT-FD` (`C:\Users\samee\.gemini\config\skills\frontend-design\SKILL.md`) + `design/DESIGN_SYSTEM.md` & `design/DASHBOARD_INFORMATION_ARCHITECTURE.md`.

## 1. Intentional Aesthetic Direction
- **Stance:** *Industrial Utilitarian Observability* — dark-mode-first, high-contrast telemetry surfaces, tabular monospace metrics, zero decorative clutter.
- **Memorable Element:** Persistent **Invariant Strip** at the top of every page showing live PostgreSQL invariant health (`I1`–`I5`), `0` oversell count, and measured sync lag (`p50`/`p95`).

## 2. Token System (CSS Variables)
- **Surfaces (Dark default / Light):** `--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--border-subtle`
- **Text:** `--text-primary`, `--text-secondary`, `--text-muted`
- **Semantic:**
  - `--color-ok` (emerald): `PAID`, `succeeded`, `in_stock`, invariants passing
  - `--color-hold` (amber): `HELD`, `pending`, `PAYMENT_PENDING`
  - `--color-sync` (cyan): `SYNC_VARIANT`, `running`, outbox relay
  - `--color-danger` (red): `OUT_OF_STOCK`, `dead`, `REFUND_REQUIRED`, invariant violation
- **Typography:** `Hanken Grotesk` (sans) + `Geist Mono` (tabular-nums for all counts, prices, IDs, latencies).

## 3. Layout Concept & ASCII Wireframes

### Overview (`/`)
```
+-----------------------------------------------------------------------+
| [InvSync]  DB: OK  Worker: Idle   [Theme]                             |
+-----------------------------------------------------------------------+
| Invariant Strip: I1-I5 OK | Oversell: 0 | Held: 12 | Sync p95: 14ms   |
+-----------+-----------------------------------------------------------+
| Rail (13) |  Overview                                                 |
| - Overview|  +------------+ +------------+ +------------+ +---------+ |
| - Catalog |  | Total SKUs | | Held Units | | Sync Lag   | | Dead    | |
| - Search  |  +------------+ +------------+ +------------+ +---------+ |
| - Reserv. |  [ Recent Activity / Lag Chart ]                          |
| - Orders  |                                                           |
+-----------+-----------------------------------------------------------+
```

### Flash Sale Lab (`/lab/flash-sale`)
```
+-----------+-----------------------------------------------------------+
| Rail      |  Flash Sale Lab                                           |
|           |  [SKU: FLASH-STOCK-1] [Buyers: 100] [Concurrency: 40]     |
|           |  [ Run Flash Sale ]                                       |
|           |  Result: 1 Succeeded | 99 Rejected | 0 Oversold           |
+-----------+-----------------------------------------------------------+
```

## 4. Self-Review Against Brief
- Checked for generic defaults: replaced generic rounded cards with crisp 1px-bordered utilitarian panels, enforced `tabular-nums` on all numeric cells, and ensured no hard-coded hex colors appear in components (all via CSS variables).
