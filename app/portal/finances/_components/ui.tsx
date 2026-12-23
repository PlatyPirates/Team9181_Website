// Shared look for the Finances pages: same tokens and pieces as Grants & Sponsors.
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import type { FinPerm } from "@/lib/finance";

export * from "@/app/portal/sponsors/_components/ui";

export function FinNav({ active, can, pending, subsDue }: {
  active: "home" | "ledger" | "budget" | "fees" | "subscriptions" | "gifts" | "requests" | "import" | "access" | "permissions" | "settings";
  can: (p: FinPerm) => boolean;
  pending?: number;
  subsDue?: number;
}) {
  const links: { key: typeof active; href: string; label: string; show: boolean; badge?: number; admin?: boolean }[] = [
    { key: "home", href: "/portal/finances", label: "Overview", show: true },
    { key: "ledger", href: "/portal/finances/ledger", label: "Ledger", show: can("view_detail") || can("record") },
    { key: "budget", href: "/portal/finances/budget", label: "Budget", show: can("view_summary") },
    { key: "fees", href: "/portal/finances/fees", label: "Fees", show: true },
    { key: "subscriptions", href: "/portal/finances/subscriptions", label: "Subscriptions", show: can("view_detail") || can("manage_subscriptions"), badge: subsDue },
    { key: "gifts", href: "/portal/finances/gifts", label: "Gifts", show: can("view_detail") },
    { key: "requests", href: "/portal/purchases", label: "Purchases ↗", show: can("submit_expense") || can("approve") || can("record"), badge: pending },
    { key: "import", href: "/portal/finances/import", label: "Import", show: can("record") || can("manage_budget") },
    { key: "access", href: "/portal/finances/admin/access", label: "Student access", show: can("grant_access") || can("manage_permissions"), admin: true },
    { key: "permissions", href: "/portal/finances/admin", label: "Permissions", show: can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/finances/admin/settings", admin: true, label: "Settings", show: can("settings") || can("manage_budget") },
  ];
  const shown = links.filter((l) => l.show);
  return (
    <>
    <MobileTabMenu items={shown} active={active} label="Finances" />
    <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Finances">
      {shown.map((l, i) => (
        <Fragment key={l.key}>
        {l.admin && !shown[i - 1]?.admin && <AdminTabsLabel />}
        <Link
          href={l.href}
          aria-current={l.key === active ? "page" : undefined}
          className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
            l.key === active
              ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
              : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
          }`}
        >
          {l.label}
          {!!l.badge && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{l.badge}</span>}
        </Link>
        </Fragment>
      ))}
    </nav>
    </>
  );
}

export function Tile({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4">
      <div className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">{label}</div>
      <div className={`mt-1 font-display text-2xl font-extrabold tabular-nums ${tone === "bad" ? "text-[color:var(--p-error-text)]" : "text-[color:var(--p-text)]"}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-[color:var(--p-text-muted)]">{sub}</div>}
    </div>
  );
}

export function Swatch({ color }: { color: string }) {
  return <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />;
}
