import { AppShell } from "@/components/domain/AppShell";
import { EmptyState } from "@/components/domain/EmptyState";

export default function RecoveryPage() {
  return (
    <AppShell>
      <h1 className="mb-4 text-xl font-semibold">Recovery</h1>
      <EmptyState title="Recovery & Reconciliation" description="Reconcile, replay, and reindex controls will be wired in Phase 10." />
    </AppShell>
  );
}
