"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatusBadge } from "@/components/domain/StatusBadge";

interface ReservationRow {
  id: string;
  variantId: string;
  buyerId: string;
  quantity: number;
  status: string;
  expiresAt: string;
}

export default function ReservationsPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery<ReservationRow[]>({
    queryKey: ["reservations"],
    queryFn: async () => {
      const res = await fetch("/api/reservations?limit=50");
      if (!res.ok) throw new Error(`Failed to load reservations (${res.status})`);
      return ((await res.json()) as { data: ReservationRow[] }).data;
    },
    refetchInterval: 5000,
  });

  const releaseMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/reservations/${id}/release`, { method: "POST" });
      if (!res.ok) throw new Error(`Release failed (${res.status})`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["metrics", "overview"] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Reservations</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading reservations...</p>
        ) : !data?.length ? (
          <EmptyState title="No reservations yet" description="Create a reservation via API or Flash Sale Lab." />
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-3">ID</th>
                  <th className="p-3">Buyer</th>
                  <th className="p-3">Qty</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Expires</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {data.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3">{r.id.slice(0, 8)}…</td>
                    <td className="p-3 font-sans">{r.buyerId}</td>
                    <td className="p-3">{r.quantity}</td>
                    <td className="p-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="p-3">{new Date(r.expiresAt).toLocaleTimeString()}</td>
                    <td className="p-3">
                      {r.status === "HELD" ? (
                        <button
                          type="button"
                          onClick={() => releaseMut.mutate(r.id)}
                          disabled={releaseMut.isPending}
                          className="rounded border border-[var(--border-subtle)] px-2 py-0.5 text-xs hover:bg-[var(--bg-elevated)]"
                        >
                          Release
                        </button>
                      ) : (
                        "—"
                      )}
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
