"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatCard } from "@/components/domain/StatCard";

interface ChaosResult {
  runId: string;
  scenario: string;
  passed: boolean;
  invariantsOk: boolean;
  details: Record<string, unknown>;
}

export default function ChaosLabPage() {
  const qc = useQueryClient();

  const mut = useMutation<ChaosResult, Error, "lease_expiry" | "drift_repair">({
    mutationFn: async (scenario) => {
      const res = await fetch("/api/lab/chaos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario }),
      });
      if (!res.ok) throw new Error(`Chaos run failed (${res.status})`);
      return ((await res.json()) as { data: ChaosResult }).data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["metrics", "overview"] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Chaos Engineering Lab</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Inject real failures (worker lease death, projection drift) and verify automatic recovery.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => mut.mutate("lease_expiry")}
            disabled={mut.isPending}
            className="rounded border border-[var(--color-hold)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--color-hold)] disabled:opacity-50"
          >
            Simulate Worker Lease Expiry
          </button>
          <button
            type="button"
            onClick={() => mut.mutate("drift_repair")}
            disabled={mut.isPending}
            className="rounded border border-[var(--color-sync)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--color-sync)] disabled:opacity-50"
          >
            Simulate Projection Drift &amp; Repair
          </button>
        </div>

        {mut.isError ? (
          <ErrorState message={mut.error.message} />
        ) : null}

        {mut.data ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Scenario" value={mut.data.scenario} />
            <StatCard label="Outcome" value={mut.data.passed ? "PASSED" : "FAILED"} />
            <StatCard label="Invariants" value={mut.data.invariantsOk ? "OK" : "VIOLATION"} />
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
