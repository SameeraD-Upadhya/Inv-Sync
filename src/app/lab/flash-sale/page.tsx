"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatCard } from "@/components/domain/StatCard";

interface FlashSaleResult {
  runId: string;
  sku: string;
  stock: number;
  buyers: number;
  succeeded: number;
  rejected: number;
  oversold: number;
  durationMs: number;
  invariantsOk: boolean;
}

export default function FlashSaleLabPage() {
  const qc = useQueryClient();
  const [stock, setStock] = useState(1);
  const [buyers, setBuyers] = useState(100);
  const [concurrency, setConcurrency] = useState(25);

  const mut = useMutation<FlashSaleResult>({
    mutationFn: async () => {
      const res = await fetch("/api/lab/flash-sale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stock, buyers, concurrency }),
      });
      if (!res.ok) throw new Error(`Flash sale run failed (${res.status})`);
      return ((await res.json()) as { data: FlashSaleResult }).data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["metrics", "overview"] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold">Flash Sale Lab</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Run real concurrent PostgreSQL reservation races against a fresh SKU.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-4 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div>
            <label className="block text-xs text-[var(--text-muted)]" htmlFor="fs-stock">
              Stock
            </label>
            <input
              id="fs-stock"
              type="number"
              min={1}
              max={100}
              value={stock}
              onChange={(e) => setStock(Number(e.target.value))}
              className="mt-1 w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-sm font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)]" htmlFor="fs-buyers">
              Buyers
            </label>
            <input
              id="fs-buyers"
              type="number"
              min={1}
              max={1000}
              value={buyers}
              onChange={(e) => setBuyers(Number(e.target.value))}
              className="mt-1 w-28 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-sm font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)]" htmlFor="fs-conc">
              Concurrency
            </label>
            <input
              id="fs-conc"
              type="number"
              min={1}
              max={40}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="mt-1 w-24 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-sm font-mono-tabular"
            />
          </div>
          <button
            type="button"
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
            className="rounded border border-[var(--color-sync)] bg-[var(--bg-elevated)] px-4 py-1.5 text-xs font-medium text-[var(--color-sync)] hover:opacity-90 disabled:opacity-50"
          >
            {mut.isPending ? "Running..." : "Run Flash Sale"}
          </button>
        </div>

        {mut.isError ? (
          <ErrorState
            message={mut.error instanceof Error ? mut.error.message : "Run failed"}
            onRetry={() => mut.mutate()}
          />
        ) : null}

        {mut.data ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Succeeded" value={mut.data.succeeded} hint={`Target stock: ${mut.data.stock}`} />
            <StatCard label="Rejected (409)" value={mut.data.rejected} />
            <StatCard label="Oversold" value={mut.data.oversold} hint={`Invariants: ${mut.data.invariantsOk ? "OK" : "FAIL"}`} />
            <StatCard label="Duration" value={`${mut.data.durationMs} ms`} hint={mut.data.sku} />
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
