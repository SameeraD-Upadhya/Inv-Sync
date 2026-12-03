"use client";

import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatCard } from "@/components/domain/StatCard";

interface SyncStatus {
  queueDepth: Record<string, number>;
}

export default function QueuePage() {
  const { data, isError, error, refetch } = useQuery<SyncStatus>({
    queryKey: ["sync", "status"],
    queryFn: async () => {
      const res = await fetch("/api/sync/status");
      if (!res.ok) throw new Error(`Queue status failed (${res.status})`);
      return ((await res.json()) as { data: SyncStatus }).data;
    },
    refetchInterval: 5000,
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">PostgreSQL Job Queue</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Pending" value={data?.queueDepth.pending ?? "—"} />
            <StatCard label="Running" value={data?.queueDepth.running ?? "—"} />
            <StatCard label="Succeeded" value={data?.queueDepth.succeeded ?? "—"} />
            <StatCard label="Dead" value={data?.queueDepth.dead ?? "—"} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
