"use client";

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded border border-[var(--color-danger)] bg-[var(--bg-surface)] p-4 text-sm"
    >
      <p className="font-medium text-[var(--color-danger)]">Error loading data</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{message}</p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs text-[var(--text-primary)] hover:opacity-90"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
