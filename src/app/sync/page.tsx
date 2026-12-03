"use client";

import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatCard } from "@/components/domain/StatCard";

interface SyncStatus {
  queueDepth: Record<string, number>;
  oldestPendingAgeSeconds: number;
  lagMs: { p50: number; p95: number; p99: number };
}

export default function SyncPage() {
  const { data, isError, error, refetch } = useQuery<SyncStatus>({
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
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Sync &amp; Outbox</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Lag p50" value={data ? `${data.lagMs.p50} ms` : "—"} />
            <StatCard label="Lag p95" value={data ? `${data.lagMs.p95} ms` : "—"} />
            <StatCard label="Lag p99" value={data ? `${data.lagMs.p99} ms` : "—"} />
            <StatCard
              label="Oldest Pending"
              value={data ? `${Math.round(data.oldestPendingAgeSeconds)} s` : "—"}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
