"use client";

import { AppShell } from "@/components/domain/AppShell";
import { StatusBadge } from "@/components/domain/StatusBadge";
import { useOverviewMetrics } from "@/lib/queries/overview";

export default function InvariantsPage() {
  const { data } = useOverviewMetrics();
  const status = data?.invariantsOk ? "succeeded" : "dead";

  const invariants = [
    { id: "I1", rule: "0 <= reserved <= on_hand" },
    { id: "I2", rule: "reserved = SUM(HELD reservation quantity)" },
    { id: "I3", rule: "on_hand = SUM(stock_movements.delta_on_hand)" },
    { id: "I4", rule: "Every reservation reaches at most one terminal state" },
    { id: "I5", rule: "search_documents.source_version <= inventory_levels.version" },
  ];

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Database Invariants (I1–I5)</h1>
        <div className="divide-y divide-[var(--border-subtle)] rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {invariants.map((inv) => (
            <div key={inv.id} className="flex items-center justify-between p-4 text-xs">
              <div>
                <span className="font-mono-tabular font-semibold">{inv.id}</span>
                <span className="ml-3 text-[var(--text-secondary)]">{inv.rule}</span>
              </div>
              <StatusBadge status={data ? status : "pending"} />
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
