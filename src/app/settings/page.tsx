"use client";

import { useState } from "react";
import { AppShell } from "@/components/domain/AppShell";

export default function SettingsPage() {
  const [adminToken, setAdminToken] = useState("");
  const [saved, setSaved] = useState(false);

  const saveToken = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("invsync_admin_token", adminToken);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  };

  return (
    <AppShell>
      <div className="max-w-md space-y-4">
        <h1 className="text-xl font-semibold">Settings</h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Admin token is stored in <code className="font-mono-tabular">sessionStorage</code> only
          for recovery/admin actions and never bundled into client code.
        </p>
        <div className="space-y-2">
          <label className="block text-xs text-[var(--text-muted)]" htmlFor="admin-token">
            Admin Token
          </label>
          <input
            id="admin-token"
            type="password"
            value={adminToken}
            onChange={(e) => setAdminToken(e.target.value)}
            placeholder="Paste ADMIN_TOKEN..."
            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={saveToken}
            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs hover:opacity-90"
          >
            Save to sessionStorage
          </button>
          {saved ? <p className="text-xs text-[var(--color-ok)]">Saved for this session.</p> : null}
        </div>
      </div>
    </AppShell>
  );
}
