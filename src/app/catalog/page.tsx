"use client";

import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";
import { ErrorState } from "@/components/domain/ErrorState";

interface ProductRow {
  id: string;
  title: string;
  brand: string | null;
  basePriceCents: number;
  catalogVersion: number;
}

export default function CatalogPage() {
  const { data, isLoading, isError, error, refetch } = useQuery<ProductRow[]>({
    queryKey: ["products"],
    queryFn: async () => {
      const res = await fetch("/api/products?limit=50");
      if (!res.ok) throw new Error(`Failed to load products (${res.status})`);
      return ((await res.json()) as { data: ProductRow[] }).data;
    },
  });

  return (
    <AppShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Catalog &amp; Stock</h1>
        {isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : "Failed to load"}
            onRetry={() => refetch()}
          />
        ) : isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading catalog...</p>
        ) : !data?.length ? (
          <EmptyState title="No products found" description="Run npm run db:seed to populate the catalog." />
        ) : (
          <div className="overflow-x-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-3">Title</th>
                  <th className="p-3">Brand</th>
                  <th className="p-3">Base Price</th>
                  <th className="p-3">Catalog Version</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 font-medium">{p.title}</td>
                    <td className="p-3 text-[var(--text-secondary)]">{p.brand ?? "—"}</td>
                    <td className="p-3 font-mono-tabular">${(p.basePriceCents / 100).toFixed(2)}</td>
                    <td className="p-3 font-mono-tabular">v{p.catalogVersion}</td>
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
