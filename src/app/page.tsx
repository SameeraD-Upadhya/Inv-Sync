"use client";

import { AppShell } from "@/components/domain/AppShell";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatCard } from "@/components/domain/StatCard";
import { useOverviewMetrics } from "@/lib/queries/overview";
import { useQuery } from "@tanstack/react-query";

interface SyncStatus {
  queueDepth: Record<string, number>;
  oldestPendingAgeSeconds: number;
  lagMs: { p50: number; p95: number; p99: number };
}

export default function OverviewPage() {
  const overview = useOverviewMetrics();
  const sync = useQuery<SyncStatus>({
    queryKey: ["sync", "status"],
    queryFn: async () => {
      const res = await fetch("/api/sync/status");
      if (!res.ok) throw new Error(`Sync status failed (${res.status})`);
      return ((await res.json()) as { data: SyncStatus }).data;
    },
    refetchInterval: 5000,
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Live PostgreSQL inventory, reservation holds, and measured sync lag.
          </p>
        </div>

        {overview.isError ? (
          <ErrorState
            message={overview.error instanceof Error ? overview.error.message : "Failed to load"}
            onRetry={() => overview.refetch()}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Variants"
              value={overview.data?.totalVariants ?? "—"}
              hint="Authoritative SKUs"
            />
            <StatCard
              label="Total On Hand"
              value={overview.data?.totalOnHand ?? "—"}
              hint={`Reserved: ${overview.data?.totalReserved ?? 0}`}
            />
            <StatCard
              label="Active Holds"
              value={overview.data?.heldReservations ?? "—"}
              hint="TTL-bounded reservations"
            />
            <StatCard
              label="Sync Lag (p50 / p95)"
              value={
                sync.data ? `${sync.data.lagMs.p50}ms / ${sync.data.lagMs.p95}ms` : "—"
              }
              hint={`Pending jobs: ${sync.data?.queueDepth.pending ?? 0}`}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
