"use client";

import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";
import { ErrorState } from "@/components/domain/ErrorState";

interface BenchRun {
  id: string;
  status: string;
  startedAt: string;
  summary: {
    buyers?: number;
    succeeded?: number;
    rejected?: number;
    oversold?: number;
    durationMs?: number;
    throughputRps?: number;
    p50Ms?: number;
    p95Ms?: number;
    p99Ms?: number;
  } | null;
}

export default function BenchmarksPage() {
  const { data, isLoading, isError, error, refetch } = useQuery<BenchRun[]>({
    queryKey: ["benchmarks"],
    queryFn: async () => {
      const res = await fetch("/api/benchmarks");
      if (!res.ok) throw new Error(`Failed to load benchmarks (${res.status})`);
      return ((await res.json()) as { data: BenchRun[] }).data;
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Performance Benchmarks</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading benchmarks...</p>
        ) : !data?.length ? (
          <EmptyState
            title="No benchmark runs recorded"
            description="Run npm run bench to record real PostgreSQL throughput and latency."
          />
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-3">Buyers</th>
                  <th className="p-3">Succeeded</th>
                  <th className="p-3">Oversold</th>
                  <th className="p-3">Throughput</th>
                  <th className="p-3">p50 / p95 / p99</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {data.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3">{r.summary?.buyers ?? "—"}</td>
                    <td className="p-3">{r.summary?.succeeded ?? "—"}</td>
                    <td className="p-3">{r.summary?.oversold ?? 0}</td>
                    <td className="p-3">{r.summary?.throughputRps ?? "—"} req/s</td>
                    <td className="p-3">
                      {r.summary ? `${r.summary.p50Ms} / ${r.summary.p95Ms} / ${r.summary.p99Ms} ms` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
