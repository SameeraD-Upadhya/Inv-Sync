"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { InvariantStrip } from "./InvariantStrip";

export const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/catalog", label: "Catalog & Stock" },
  { href: "/search", label: "Search" },
  { href: "/reservations", label: "Reservations" },
  { href: "/orders", label: "Orders" },
  { href: "/sync", label: "Sync & Outbox" },
  { href: "/queue", label: "Job Queue" },
  { href: "/recovery", label: "Recovery" },
  { href: "/lab/flash-sale", label: "Flash Sale Lab" },
  { href: "/lab/chaos", label: "Chaos Lab" },
  { href: "/benchmarks", label: "Benchmarks" },
  { href: "/invariants", label: "Invariants" },
  { href: "/settings", label: "Settings" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleTheme = () => {
    document.documentElement.classList.toggle("light");
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="flex h-12 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded border border-[var(--border-subtle)] px-2 py-1 text-xs md:hidden"
            aria-label="Toggle navigation"
          >
            Menu
          </button>
          <Link href="/" className="text-sm font-semibold tracking-tight">
            InvSync
          </Link>
          <span className="hidden text-xs text-[var(--text-muted)] sm:inline">
            PostgreSQL-only Inventory &amp; Sync
          </span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          Toggle theme
        </button>
      </header>

      <InvariantStrip />

      <div className="flex flex-1">
        <nav
          aria-label="Primary"
          className={`${
            mobileOpen ? "block" : "hidden"
          } w-52 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 md:block`}
        >
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`block rounded px-2.5 py-1.5 text-xs transition-colors ${
                      active
                        ? "bg-[var(--bg-elevated)] font-medium text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
