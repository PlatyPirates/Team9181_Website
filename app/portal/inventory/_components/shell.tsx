"use client";
// Inventory shell: shared catalog / permissions / counts for every page, the band of tabs on top and the
// phone's bar along the bottom (the same look as Documentation and Tasks, from components/portal/look). Data loads in the browser from Supabase.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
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
      <div className="min-w-0 overflow-x-clip pb-24 md:pb-0 phone-land:pb-24! print:overflow-visible">{children}</div>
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

function activeTab(path: string): InvTab {
  const rest = path.replace(/^\/portal\/inventory\/?/, "");
  if (!rest) return "home";
  if (rest.startsWith("p/") || rest.startsWith("parts") || rest.startsWith("new")) return "parts";
  if (rest.startsWith("l/") || rest.startsWith("locations") || rest.startsWith("labels")) return "locations";
  if (rest.startsWith("admin/access")) return "permissions";
  if (rest.startsWith("admin")) return "settings";
  return (rest.split("/")[0] as InvTab) || "home";
}

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/** The band of tabs under the portal header (md and up), like Documentation and Tasks. The Admin pages slide out
 *  beside the Admin tab, and every page has a search box on the right. */
function DesktopNav() {
  const { can, counts } = useInv();
  const path = usePathname();
  const active = activeTab(path);
  const router = useRouter();
  const tabs = TABS.filter((t) => !t.admin);
  const admin = TABS.filter((t) => t.admin && (!t.perm || can(t.perm)));
  const onAdmin = admin.some((t) => t.key === active);
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? onAdmin;
  useEffect(() => () => setPicked(null), []); // Next keeps a page you leave, so it's put back as it was
  return (
    <nav className={`${bandCls} flex-wrap phone-land:hidden!`} aria-label="Inventory">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={tabCls(t.key === active)}>
          {t.label}{t.key === "requests" && <Count n={counts.requests} />}
        </Link>
      ))}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(onAdmin)}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={active} items={admin.map((t) => ({ key: t.key, label: t.label, href: t.href }))} /></div>
        </div>
      )}
      <form role="search" className="ml-auto self-center py-1" onSubmit={(e) => {
        e.preventDefault();
        const q = new FormData(e.currentTarget).get("q")?.toString().trim();
        if (q) router.push(`/portal/inventory/parts?q=${encodeURIComponent(q)}`);
      }}>
        <input name="q" type="search" placeholder="Search parts" aria-label="Search parts"
          className="portal-surface w-56 rounded-[10px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-1.5 text-sm text-[color:var(--p-text)] lg:w-72" />
      </form>
    </nav>
  );
}

const ICONS = {
  home: <path d="m3 11 9-8 9 8M5.5 9.5V20h5v-6h3v6h5V9.5" />,
  parts: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
  scan: <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9v6M11 9v6M14 9v6M17 9v6" />,
  locations: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  builds: <path d="M14.5 6.5a4 4 0 0 0 5 5l-8.8 8.8a2.1 2.1 0 0 1-3-3l8.8-8.8a4 4 0 0 0-2-2zM14.5 6.5 17 4" />,
  orders: <><path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  requests: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" /><path d="M3.5 4v4.5H8M12 7.5V12l3 2" /></>,
  permissions: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;

/** The phone bar's tabs in order. As many as fit go on the bar (at least 75px a slot, as in portrait), with Scan
 *  moved to the middle; the rest go in More. Permissions and Settings sit under an Admin heading there. */
const PHONE_TABS: { key: InvTab; icon: keyof typeof ICONS }[] = [
  { key: "home", icon: "home" }, { key: "parts", icon: "parts" }, { key: "scan", icon: "scan" }, { key: "locations", icon: "locations" },
  { key: "builds", icon: "builds" }, { key: "orders", icon: "orders" }, { key: "requests", icon: "requests" }, { key: "history", icon: "history" },
  { key: "permissions", icon: "permissions" }, { key: "settings", icon: "settings" },
];
const SCAN: (typeof TABS)[number] = { key: "scan", href: "/portal/inventory/scan", label: "Scan" };
const SLOT_PX = 75;
const PORTRAIT_SLOTS = 5;

/** How many slots fit across the screen. The server and first paint assume a phone held upright.
 *  The bar shows below `md`, and on a phone held sideways (`phone-land:` in globals.css). */
function useSlots() {
  return useSyncExternalStore(
    (on) => { window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); },
    // An odd number, so Scan has a true middle slot.
    () => { const n = Math.max(PORTRAIT_SLOTS, Math.floor(window.innerWidth / SLOT_PX)); return n % 2 ? n : n - 1; },
    () => PORTRAIT_SLOTS,
  );
}

/** A phone's bar along the bottom: as many tabs as fit, then More with the rest (none when they all fit). */
function BottomNav() {
  const { can, counts } = useInv();
  const path = usePathname();
  const active = activeTab(path);
  const fit = useSlots();
  const [open, setOpen] = useState(false);
  useEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  // Scan is only on the phone bar, not in the desktop tabs.
  const all = PHONE_TABS.map((p) => ({ ...(TABS.find((t) => t.key === p.key) ?? SCAN), icon: p.icon })).filter((t) => !t.perm || can(t.perm));
  const first = all.length <= fit ? all : all.slice(0, fit - 1);
  const more = all.slice(first.length);
  // Scan goes in the middle of the bar (More counts as a slot). With an even number of slots, just left of it.
  const rest = first.filter((t) => t.key !== "scan"), scan = first.find((t) => t.key === "scan");
  const mid = Math.floor((first.length + (more.length ? 1 : 0) - 1) / 2);
  const onBar = scan ? [...rest.slice(0, mid), scan, ...rest.slice(mid)] : rest;
  const moreOn = more.some((t) => t.key === active);
  const dot = counts.requests > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{counts.requests} requests waiting</span></span>;
  return (
    <nav aria-label="Inventory" className={`${barCls} w-full max-w-[100vw] phone-land:grid!`} style={{ gridTemplateColumns: `repeat(${onBar.length + (more.length ? 1 : 0)}, minmax(0, 1fr))` }}>
      {onBar.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={slot}>
          <Icon name={t.icon} /><span className={slotLabel(t.key === active)}>{t.label}</span>
          {t.key === "requests" && dot}
        </Link>
      ))}
      {more.length > 0 && (
        <div className="relative min-w-0">
          {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
            <Icon name="more" /><span className={slotLabel(moreOn)}>More</span>
            {more.some((t) => t.key === "requests") && dot}
          </button>
          {open && (
            <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
              {more.map((t, i) => (
                <Fragment key={t.key}>
                  {t.admin && i > 0 && !more[i - 1]!.admin && (
                    <div className="mt-1 border-t border-[color:var(--p-border)] px-4 pb-1 pt-2 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-faint)]">Admin</div>
                  )}
                  <Link role="menuitem" href={t.href} onClick={() => setOpen(false)} aria-current={t.key === active ? "page" : undefined}
                    className={`block px-4 py-3 text-sm text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)] ${t.key === active ? "font-bold" : ""}`}>
                    {t.label}{t.key === "requests" && <Count n={counts.requests} />}
                  </Link>
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

const crumbLink = "text-inherit! no-underline hover:underline focus-visible:underline";

/** One step of the header path; with href it links to that level. */
export type Crumb = { label: string; href?: string };

/** Tabs, then the page, laid out like Documentation and Tasks.
 *  eyebrow is the path above the title: plain text, or crumbs (category or location levels) that link to each level.
 *  It starts at Inventory, and is left out when it only repeats the title. `title` can be left out (Home has its own). */
export function InvPage({ eyebrow, title, sub, actions, children }: {
  eyebrow?: string | Crumb[]; title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; /** No longer used: pages are full width. */ wide?: boolean;
}) {
  const { error, ready, can } = useInv();
  const crumbs: Crumb[] = typeof eyebrow === "string" ? (eyebrow === title ? [] : [{ label: eyebrow }]) : eyebrow ?? [];
  return (
    <>
      <div className="contents print:hidden"><DesktopNav /></div>
      <main className="min-w-0 px-4 py-5 text-[color:var(--p-text)] md:px-7 md:py-[22px]">
        {(title || actions) && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0 flex-[1_1_18rem]">
              {crumbs.length > 0 && (
                <nav aria-label="Path" className="flex flex-wrap items-baseline text-[13px] text-[color:var(--t-muted)]">
                  <Link href="/portal/inventory" className={crumbLink}>Inventory</Link>
                  {crumbs.map((c, i) => (
                    <Fragment key={i}>
                      <span aria-hidden className="mx-1.5">›</span>
                      {c.href ? <Link href={c.href} className={crumbLink}>{c.label}</Link> : <span>{c.label}</span>}
                    </Fragment>
                  ))}
                </nav>
              )}
              {title && <h1 className={`${h1Cls} break-words`}>{title}</h1>}
              {sub && <div className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}
            </div>
            {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
          </div>
        )}
        {error ? (
          <p className="rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]">{error}</p>
        ) : ready && !can("open_app") ? (
          <p className="rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm">Inventory isn&apos;t turned on for your account. Ask a Lead.</p>
        ) : children}
      </main>
    </>
  );
}
