"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";
import { ErrorState } from "@/components/domain/ErrorState";
import { StatusBadge } from "@/components/domain/StatusBadge";

interface SearchItem {
  variantId: string;
  sku: string;
  title: string;
  brand: string | null;
  salable: number;
  inStock: boolean;
  priceCents: number;
  sourceVersion: number;
  rank: number;
}

export default function SearchPage() {
  const [q, setQ] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{ items: SearchItem[] }>({
    queryKey: ["search", q, inStockOnly],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (inStockOnly) params.set("inStock", "true");
      params.set("limit", "50");
      const res = await fetch(`/api/search?${params.toString()}`);
      if (!res.ok) throw new Error(`Search failed (${res.status})`);
      return ((await res.json()) as { data: { items: SearchItem[] } }).data;
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Search (PostgreSQL FTS)</h1>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search title, brand, or SKU..."
            className="w-72 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm"
          />
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => setInStockOnly(e.target.checked)}
            />
            In-stock only
          </label>
        </div>

        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Search failed"}
            onRetry={() => refetch()}
          />
        ) : isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Searching...</p>
        ) : !data?.items.length ? (
          <EmptyState
            title="No matching search documents"
            description="Run a sync drain or reindex in Recovery if search_documents is empty."
          />
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Title</th>
                  <th className="p-3">Salable</th>
                  <th className="p-3">Price</th>
                  <th className="p-3">Version</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {data.items.map((item) => (
                  <tr key={item.variantId}>
                    <td className="p-3">{item.sku}</td>
                    <td className="p-3 font-sans">{item.title}</td>
                    <td className="p-3">{item.salable}</td>
                    <td className="p-3">${(item.priceCents / 100).toFixed(2)}</td>
                    <td className="p-3">v{item.sourceVersion}</td>
                    <td className="p-3">
                      <StatusBadge status={item.inStock ? "in_stock" : "OUT_OF_STOCK"} />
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
