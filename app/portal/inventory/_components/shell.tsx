"use client";
// Inventory shell: shared catalog / permissions / counts for every page, the desktop tab bar
// (same look as Purchases) and the phone bottom nav. Data loads in the browser from Supabase.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Catalog, InvPerm } from "@/lib/inventory";
import { cachedCatalog, errMsg, loadCatalog, loadPerms, rpc } from "@/lib/inventory-client";

interface Inv {
  catalog: Catalog | null;
  perms: Set<InvPerm>;
  can: (p: InvPerm) => boolean;
  counts: { requests: number; low: number };
  ready: boolean;
  error: string | null;
  reloadCatalog: () => Promise<void>;
  refreshCounts: () => void;
}

const Ctx = createContext<Inv | null>(null);
export const useInv = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useInv outside InvProvider");
  return v;
};

/** `bare` leaves out the phone bar: the Settings app shows Inventory's settings under its own. */
export function InvProvider({ bare, children }: { bare?: boolean; children: ReactNode }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [perms, setPerms] = useState<Set<InvPerm>>(new Set());
  const [counts, setCounts] = useState({ requests: 0, low: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshCounts = useCallback(() => {
    rpc<{ requests: number; low: number } | null>("inv_counts").then((c) => c && setCounts(c)).catch(() => {});
  }, []);

  useEffect(() => {
    // Show the cached lists right away, then check the version in the background.
    Promise.resolve().then(() => { const cached = cachedCatalog(); if (cached) setCatalog((c) => c ?? cached); });
    Promise.all([loadCatalog(), loadPerms()])
      .then(([c, p]) => { setCatalog(c); setPerms(p); setReady(true); })
      .catch((e) => { setError(errMsg(e)); setReady(true); });
    refreshCounts();
  }, [refreshCounts]);

  const reloadCatalog = useCallback(async () => setCatalog(await loadCatalog(true)), []);
  const value = useMemo<Inv>(() => ({
    catalog, perms, can: (p) => perms.has(p), counts, ready, error, reloadCatalog, refreshCounts,
  }), [catalog, perms, counts, ready, error, reloadCatalog, refreshCounts]);

  if (bare) return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
  return (
    <Ctx.Provider value={value}>
      {/* Nothing may widen the page past the screen: on a phone that pushes the fixed bottom bar partly off screen.
          Wide things (tables, label sheets) scroll inside their own box. */}
      <div className="min-w-0 overflow-x-clip pb-24 md:pb-0 print:overflow-visible">{children}</div>
      <BottomNav />
    </Ctx.Provider>
  );
}

export type InvTab = "home" | "parts" | "locations" | "builds" | "history" | "orders" | "requests" | "scan" | "permissions" | "settings";

const TABS: { key: InvTab; href: string; label: string; perm?: InvPerm; admin?: boolean }[] = [
  { key: "home", href: "/portal/inventory", label: "Home" },
  { key: "parts", href: "/portal/inventory/parts", label: "Parts" },
  { key: "locations", href: "/portal/inventory/locations", label: "Locations" },
  { key: "builds", href: "/portal/inventory/builds", label: "Builds" },
  { key: "history", href: "/portal/inventory/history", label: "History" },
  { key: "orders", href: "/portal/inventory/orders", label: "Orders" },
  { key: "requests", href: "/portal/inventory/requests", label: "Requests" },
  { key: "permissions", href: "/portal/inventory/admin/access", label: "Permissions", perm: "manage_permissions", admin: true },
  { key: "settings", href: "/portal/inventory/admin/settings", label: "Settings", perm: "settings", admin: true },
];

const PHONE_TABS: { key: InvTab; href: string; label: string; icon: string }[] = [
  { key: "home", href: "/portal/inventory", label: "Home", icon: "⌂" },
  { key: "parts", href: "/portal/inventory/parts", label: "Parts", icon: "▦" },
  { key: "scan", href: "/portal/inventory/scan", label: "Scan", icon: "⌗" },
  { key: "history", href: "/portal/inventory/history", label: "History", icon: "↺" },
  { key: "orders", href: "/portal/inventory/orders", label: "Orders", icon: "▤" },
];

function activeTab(path: string): InvTab {
  const rest = path.replace(/^\/portal\/inventory\/?/, "");
  if (!rest) return "home";
  if (rest.startsWith("p/") || rest.startsWith("parts") || rest.startsWith("new")) return "parts";
  if (rest.startsWith("l/") || rest.startsWith("locations") || rest.startsWith("labels")) return "locations";
  if (rest.startsWith("admin/access")) return "permissions";
  if (rest.startsWith("admin")) return "settings";
  return (rest.split("/")[0] as InvTab) || "home";
}

/** Desktop tab bar, Purchases style: current tab as a gold pill, Admin tabs after a label. */
export function InvNav() {
  const { can, counts } = useInv();
  const active = activeTab(usePathname());
  const shown = TABS.filter((t) => !t.perm || can(t.perm));
  return (
    <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 md:flex" aria-label="Inventory">
      {shown.map((t, i) => (
        <Fragment key={t.key}>
          {t.admin && !shown[i - 1]?.admin && (
            <span className="ml-1 inline-flex items-center self-stretch border-l border-[color:var(--p-border)] pl-3 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-muted)]" aria-hidden>Admin</span>
          )}
          <Link href={t.href} aria-current={t.key === active ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
              t.key === active ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"}`}>
            {t.label}
            {t.key === "requests" && counts.requests > 0 && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{counts.requests}</span>}
          </Link>
        </Fragment>
      ))}
    </nav>
  );
}

/** Phone-only menu for the tabs that aren't in the bottom nav. */
function MoreMenu() {
  const { can, counts } = useInv();
  const [open, setOpen] = useState(false);
  const items = [
    { href: "/portal/inventory/locations", label: "Locations" },
    { href: "/portal/inventory/builds", label: "Builds" },
    { href: "/portal/inventory/requests", label: `Requests${counts.requests ? ` (${counts.requests})` : ""}` },
    ...(can("manage_permissions") ? [{ href: "/portal/inventory/admin/access", label: "Permissions" }] : []),
    ...(can("settings") ? [{ href: "/portal/inventory/admin/settings", label: "Settings" }] : []),
  ];
  return (
    <div className="relative md:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="relative rounded border border-[color:var(--p-border-strong)] px-3 py-2 font-mono text-xs uppercase tracking-[0.12em] text-[color:var(--p-accent)]">
        More{counts.requests > 0 && <span className="absolute -right-1.5 -top-1.5 size-3 rounded-full bg-[#b91c1c]" aria-label="requests waiting" />}
      </button>
      {open && (
        <div className="portal-surface absolute left-0 sm:left-auto sm:right-0 z-30 mt-1 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-lg">
          {items.map((i) => (
            <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className="block px-4 py-3 text-sm text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-hint-bg)]">{i.label}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

function BottomNav() {
  const { can } = useInv();
  const active = activeTab(usePathname());
  const admin = [
    ...(can("manage_permissions") ? [{ key: "permissions" as InvTab, href: "/portal/inventory/admin/access", label: "Permissions" }] : []),
    ...(can("settings") ? [{ key: "settings" as InvTab, href: "/portal/inventory/admin/settings", label: "Settings" }] : []),
  ];
  return (
    <nav aria-label="Inventory" className={`portal-surface fixed inset-x-0 bottom-0 z-40 grid w-full max-w-[100vw] ${admin.length ? "grid-cols-6" : "grid-cols-5"} border-t border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] pb-[env(safe-area-inset-bottom)] md:hidden`}>
      {PHONE_TABS.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}
          className="flex min-w-0 flex-col items-center gap-0.5 py-2 text-[color:var(--p-accent)] no-underline">
          <span aria-hidden className="text-lg leading-none">{t.icon}</span>
          <span className={`max-w-full truncate rounded px-1.5 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.08em] ${t.key === active ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`}>{t.label}</span>
        </Link>
      ))}
      {admin.length > 0 && <AdminButton items={admin} active={active} />}
    </nav>
  );
}

/** Lead-only Admin slot in the phone bottom bar: opens a small menu of the Admin tabs. */
function AdminButton({ items, active }: { items: { key: InvTab; href: string; label: string }[]; active: InvTab }) {
  const [open, setOpen] = useState(false);
  const on = items.some((i) => i.key === active);
  return (
    <div className="relative min-w-0">
      {open && <button type="button" aria-label="Close admin menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu"
        className="relative z-10 flex w-full flex-col items-center gap-0.5 py-2 text-[color:var(--p-accent)]">
        <span aria-hidden className="text-lg leading-none">⚙</span>
        <span className={`max-w-full truncate rounded px-1.5 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.08em] ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`}>Admin</span>
      </button>
      {open && (
        <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-44 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
          <div className="px-4 pb-1 pt-2 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-faint)]">Admin</div>
          {items.map((i) => (
            <Link key={i.key} role="menuitem" href={i.href} onClick={() => setOpen(false)} aria-current={i.key === active ? "page" : undefined}
              className={`block px-4 py-3 text-sm no-underline hover:bg-[color:var(--p-hint-bg)] ${i.key === active ? "font-bold text-[color:var(--p-text)]" : "text-[color:var(--p-text)]"}`}>{i.label}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

const crumbLink = "text-inherit no-underline hover:underline focus-visible:underline";

/** One step of the header path; with href it links to that level. */
export type Crumb = { label: string; href?: string };

/** Page header (eyebrow, title, subtitle, actions) + tab bar, like the other portal apps.
 *  eyebrow is plain text, or a path of crumbs (category or location levels) that link to each level. INV goes home. */
export function InvPage({ eyebrow, title, sub, actions, children, wide }: {
  eyebrow: string | Crumb[]; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean;
}) {
  const { error, ready, can } = useInv();
  return (
    <main className={`mx-auto w-full min-w-0 ${wide ? "max-w-[1400px]" : "max-w-[1200px]"} px-4 py-6 sm:px-6 md:py-10`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_18rem]">
          <nav aria-label="Path" className="flex flex-wrap items-baseline font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
            <Link href="/portal/inventory" className={crumbLink}>INV</Link>
            <span aria-hidden className="mx-1.5">·</span>
            {typeof eyebrow === "string" ? <span>{eyebrow}</span> : eyebrow.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && <span aria-hidden className="mx-1.5">›</span>}
                {c.href ? <Link href={c.href} className={crumbLink}>{c.label}</Link> : <span>{c.label}</span>}
              </Fragment>
            ))}
          </nav>
          <h1 className="mt-1 break-words font-display text-3xl font-extrabold text-[color:var(--p-text)] md:text-4xl">{title}</h1>
          {sub && <div className="mt-1 max-w-2xl text-[color:var(--p-text-muted)]">{sub}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <MoreMenu />
        </div>
      </div>
      <InvNav />
      {error ? (
        <p className="mt-6 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]">{error}</p>
      ) : ready && !can("open_app") ? (
        <p className="mt-6 rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm">Inventory isn&apos;t turned on for your account. Ask a Lead.</p>
      ) : (
        <div className="mt-5">{children}</div>
      )}
    </main>
  );
}
