"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatusBadge } from "@/components/domain/StatusBadge";

interface OrderRow {
  id: string;
  reservationId: string;
  status: string;
  amountCents: number;
  createdAt: string;
}

export default function OrdersPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery<OrderRow[]>({
    queryKey: ["orders"],
    queryFn: async () => {
      const res = await fetch("/api/orders?limit=50");
      if (!res.ok) throw new Error(`Failed to load orders (${res.status})`);
      return ((await res.json()) as { data: OrderRow[] }).data;
    },
    refetchInterval: 5000,
  });

  const payMut = useMutation({
    mutationFn: async ({ id, outcome }: { id: string; outcome: "SUCCESS" | "FAILURE" }) => {
      const res = await fetch(`/api/orders/${id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulateOutcome: outcome }),
      });
      if (!res.ok) throw new Error(`Pay failed (${res.status})`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["metrics", "overview"] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Orders &amp; Payments</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading orders...</p>
        ) : !data?.length ? (
          <EmptyState title="No orders yet" description="Orders appear here after checkout." />
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-3">Order ID</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Actions (Simulated)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {data.map((o) => (
                  <tr key={o.id}>
                    <td className="p-3">{o.id.slice(0, 8)}…</td>
                    <td className="p-3">${(o.amountCents / 100).toFixed(2)}</td>
                    <td className="p-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="p-3">
                      {["CREATED", "PAYMENT_PENDING", "PAYMENT_FAILED"].includes(o.status) ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => payMut.mutate({ id: o.id, outcome: "SUCCESS" })}
                            className="rounded border border-[var(--color-ok)] px-2 py-0.5 text-xs text-[var(--color-ok)]"
                          >
                            Pay OK
                          </button>
                          <button
                            type="button"
                            onClick={() => payMut.mutate({ id: o.id, outcome: "FAILURE" })}
                            className="rounded border border-[var(--color-danger)] px-2 py-0.5 text-xs text-[var(--color-danger)]"
                          >
                            Fail
                          </button>
                        </div>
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
