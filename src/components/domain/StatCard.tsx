"use client";

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="text-xs text-[var(--text-muted)]">{label}</div>
      <div className="mt-1 text-2xl font-semibold font-mono-tabular text-[var(--text-primary)]">
        {value}
      </div>
      {hint ? <div className="mt-1 text-xs text-[var(--text-secondary)]">{hint}</div> : null}
    </div>
  );
}
