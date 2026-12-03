"use client";

type Tone = "ok" | "hold" | "sync" | "danger" | "neutral";

const TONE_MAP: Record<string, Tone> = {
  PAID: "ok",
  CONFIRMED: "ok",
  succeeded: "ok",
  REFUNDED: "ok",
  HELD: "hold",
  pending: "hold",
  PAYMENT_PENDING: "hold",
  CREATED: "hold",
  running: "sync",
  SYNC_VARIANT: "sync",
  OUT_OF_STOCK: "danger",
  dead: "danger",
  REFUND_REQUIRED: "danger",
  PAYMENT_FAILED: "danger",
  EXPIRED: "neutral",
  RELEASED: "neutral",
  CANCELLED: "neutral",
};

const TONE_STYLES: Record<Tone, string> = {
  ok: "border-[var(--color-ok)] text-[var(--color-ok)]",
  hold: "border-[var(--color-hold)] text-[var(--color-hold)]",
  sync: "border-[var(--color-sync)] text-[var(--color-sync)]",
  danger: "border-[var(--color-danger)] text-[var(--color-danger)]",
  neutral: "border-[var(--border-subtle)] text-[var(--text-secondary)]",
};

export function StatusBadge({ status }: { status: string }) {
  const tone = TONE_MAP[status] ?? "neutral";
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium font-mono-tabular ${TONE_STYLES[tone]}`}
    >
      {status}
    </span>
  );
}
