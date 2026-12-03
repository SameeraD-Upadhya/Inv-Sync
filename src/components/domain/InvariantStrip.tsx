"use client";

import { useOverviewMetrics } from "@/lib/queries/overview";

export function InvariantStrip() {
  const { data, isError, isLoading } = useOverviewMetrics();

  if (isLoading) {
    return (
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs text-[var(--text-muted)]">
        Checking PostgreSQL invariants...
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="border-b border-[var(--color-danger)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs text-[var(--color-danger)]">
        Invariant Strip: API unreachable (stale/error)
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs font-mono-tabular">
      <span className={data.invariantsOk ? "text-[var(--color-ok)]" : "text-[var(--color-danger)]"}>
        Invariants I1–I5: {data.invariantsOk ? "OK" : "VIOLATION"}
      </span>
      <span className="text-[var(--text-secondary)]">
        Variants: {data.totalVariants}
      </span>
      <span className="text-[var(--text-secondary)]">
        On Hand: {data.totalOnHand}
      </span>
      <span className="text-[var(--color-hold)]">
        Held: {data.totalReserved} ({data.heldReservations} active)
      </span>
      <span className="text-[var(--color-sync)]">
        Pending Jobs: {data.pendingJobs}
      </span>
      {data.deadJobs > 0 ? (
        <span className="text-[var(--color-danger)]">Dead Jobs: {data.deadJobs}</span>
      ) : null}
    </div>
  );
}
