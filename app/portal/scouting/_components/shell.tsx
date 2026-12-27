"use client";
// The Competition app's portal pages, laid out like Tasks: the tabs, and what every page shares.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdminSlot, Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { pingOfficial } from "@/lib/official-ping";
import type { SctPerm } from "@/lib/scouting";
import { errorBox, muted } from "./ui";

export interface EventRow { id: string; name: string; code: string | null; starts: string | null; ends: string | null; pack: string | null; active: boolean; teams: number; matches: number; entries: number }
export interface PackRow { id: string; name: string; season: number; version: number; updated: string; /** The draft has changes nobody has published. */ changed: boolean }
export interface DeviceRow { id: string; name: string; paired: boolean; seen: string | null; code: string | null; /** A pit screen, not a scouting tablet. */ pit?: boolean; /** A shared tablet that may be used for Pit Crew. */ crew?: boolean }
interface Boot { perms: SctPerm[]; /** Robot problem reports to check, for those who may. */ reports?: number; events: EventRow[]; packs: PackRow[]; devices: DeviceRow[] | null }

interface Shared { boot: Boot; can: (p: SctPerm) => boolean; reload: () => Promise<void>; /** Goes up when an entry arrives. */ version: number }
const Ctx = createContext<Shared | null>(null);
export const useScouting = () => { const v = useContext(Ctx); if (!v) throw new Error("useScouting outside ScoutingProvider"); return v; };

export function ScoutingProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<Boot | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(async () => {
    try { setBoot(await rpc<Boot | null>("sct_boot")); setErr(null); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { Promise.resolve().then(reload); }, [reload, version]);
  useEffect(() => {
    const client = sb();
    let t: ReturnType<typeof setTimeout> | null = null, live = false;
    const fire = () => { if (document.visibilityState !== "visible") return; if (t) clearTimeout(t); t = setTimeout(() => setVersion((v) => v + 1), 800); };
    const ch = client.channel("scouting").on("broadcast", { event: "changed" }, fire).subscribe((s) => { live = s === "SUBSCRIBED"; });
    const poll = setInterval(() => { if (!live) fire(); }, 60_000);
    document.addEventListener("visibilitychange", fire);
    return () => { if (t) clearTimeout(t); clearInterval(poll); document.removeEventListener("visibilitychange", fire); client.removeChannel(ch); };
  }, []);
  const now = boot?.events.find((e) => e.active), [code, starts, ends] = [now?.code, now?.starts, now?.ends];
  useEffect(() => {
    const go = () => pingOfficial({ code, starts, ends });
    go();
    const t = setInterval(go, 150_000);
    return () => clearInterval(t);
  }, [code, starts, ends]);
  const value = useMemo<Shared | null>(() => (boot ? { boot, can: (p) => boot.perms.includes(p), reload, version } : null), [boot, reload, version]);
  if (!value) {
    return (
      <main className="px-4 py-5 md:px-7 md:py-[22px]">
        <h1 className={h1Cls}>Competition</h1>
        {err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>{boot === null ? "Competition isn't turned on for your account. Ask a Lead." : "Loading…"}</p>}
      </main>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const BASE = "/portal/scouting";
const ADMIN: { href: string; label: string; perm: SctPerm; or?: SctPerm }[] = [
  { href: `${BASE}/event`, label: "Events", perm: "manage_event" }, { href: `${BASE}/packs`, label: "Season packs", perm: "packs" },
  { href: `${BASE}/tablets`, label: "Tablets", perm: "tablets" }, { href: `${BASE}/crew`, label: "Pit Crew", perm: "pit_setup", or: "give_drive_badge" }, { href: `${BASE}/access`, label: "Permissions", perm: "manage_permissions" },
];
type Tab = "match" | "scouting" | "strategy" | "teams" | "pit" | "admin";
const TAB: Record<string, Tab> = { "": "match", progress: "scouting", shifts: "scouting", data: "scouting", dashboard: "strategy", plan: "strategy", picklist: "strategy", teams: "teams", pit: "pit", event: "admin", packs: "admin", tablets: "admin", crew: "admin", access: "admin" };

function useNav() {
  const { can } = useScouting();
  const at = usePathname().slice(BASE.length + 1).split("/")[0] ?? "";
  return { at, active: TAB[at] ?? null, admin: ADMIN.filter((a) => can(a.perm) || (a.or && can(a.or))), teams: can("see_data") };
}

/** The band of tabs under the portal header (md and up). */
function DesktopNav() {
  const { at, active, admin, teams } = useNav();
  // The Admin pages slide out beside the Admin tab when it's clicked. They start out showing on an Admin page.
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? active === "admin";
  useEffect(() => () => setPicked(null), []);  // Next keeps a page you leave, so it's put back as it was
  const tabs: { key: Tab; href: string; label: string }[] = [
    { key: "match", href: BASE, label: "Match day" }, { key: "scouting", href: `${BASE}/progress`, label: "Scouting" },
    ...(teams ? [{ key: "strategy" as Tab, href: `${BASE}/dashboard`, label: "Strategy" }, { key: "teams" as Tab, href: `${BASE}/teams`, label: "Teams" }] : []), { key: "pit", href: `${BASE}/pit`, label: "Pit screen" },
  ];
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Competition">
      {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={tabCls(t.key === active)}>{t.label}</Link>)}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(active === "admin")}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[30rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={`${BASE}/${at}`} items={admin.map((a) => ({ key: a.href, ...a }))} /></div>
        </div>
      )}
    </nav>
  );
}

function BottomNav() {
  const { active, admin, teams } = useNav();
  const item = (href: string, icon: string, label: string, key?: Tab) => (
    <Link href={href} aria-current={key && key === active ? "page" : undefined} className={slot}>
      <span aria-hidden className="text-lg leading-none">{icon}</span><span className={slotLabel(!!key && key === active)}>{label}</span>
    </Link>
  );
  return (
    <nav aria-label="Competition" className={`${barCls} ${["grid-cols-4", "grid-cols-5", "grid-cols-6"][Number(teams) + Number(admin.length > 0)]}`}>
      {item(BASE, "⌂", "Match", "match")}
      {item(`${BASE}/progress`, "▦", "Scouting", "scouting")}
      {/* A full load, because the scouting app is its own offline page. */}
      <a href="/scout" className={slot}><span aria-hidden className="text-lg leading-none">＋</span><span className={slotLabel(false)}>Scout</span></a>
      {/* Teams is in the row of buttons on these pages, so the bar isn't too crowded. */}
      {teams && item(`${BASE}/dashboard`, "◴", "Strategy", active === "teams" ? "teams" : "strategy")}
      {item(`${BASE}/pit`, "▣", "Pit", "pit")}
      {admin.length > 0 && <AdminSlot items={admin} on={active === "admin"} />}
    </nav>
  );
}

/** Tabs, then the page. Scouting pages get their row of joined buttons beside the title. */
export function Page({ title, sub, actions, need, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; need?: SctPerm | SctPerm[]; children: ReactNode }) {
  const { can } = useScouting();
  const { at, active } = useNav();
  const to = (page: string, label: string) => ({ key: `${BASE}/${page}`, href: `${BASE}/${page}`, label });
  const row = active === "scouting" ? [to("progress", "Progress"), to("shifts", "Shifts"), ...(can("see_data") ? [to("data", "Entries")] : [])] : active === "strategy" || active === "teams" ? [to("dashboard", "Dashboard"), to("plan", "Match plan"), ...(can("picklist") ? [to("picklist", "Picklist")] : [])] : [];
  const phone = active === "strategy" || active === "teams" ? [...row, to("teams", "Teams")] : row, wide = active === "teams" ? [] : row;
  return (
    <>
      <DesktopNav />
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0"><h1 className={h1Cls}>{title}</h1>{sub && <div className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
          {(row.length > 0 || actions) && <div className="flex max-w-full flex-wrap items-center gap-2">
            {wide.length > 0 && <div className="hidden max-w-full md:block"><Seg label="Pages" active={`${BASE}/${at}`} items={wide} /></div>}{phone.length > 0 && <div className="max-w-full md:hidden"><Seg label="Pages" active={`${BASE}/${at}`} items={phone} /></div>}{actions}</div>}
        </div>
        {need && ![need].flat().some(can) ? <p className={muted}>You don&apos;t have permission to open this page.</p> : children}
      </main>
      <BottomNav />
    </>
  );
}

/** Loads again when an entry arrives; keeps showing the last copy meanwhile. */
export function useLoad<T>(key: string, load: () => Promise<T>): { data: T | null; err: string | null; reload: () => Promise<void> } {
  const { version } = useScouting();
  const [s, setS] = useState<{ key: string; data: T | null; err: string | null }>({ key, data: null, err: null });
  const fn = useRef(load);
  useEffect(() => { fn.current = load; }, [load]);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    try { const data = await fn.current(); if (n === seq.current) setS({ key, data, err: null }); }
    catch (e) { if (n === seq.current) setS((o) => ({ key, data: o.key === key ? o.data : null, err: errMsg(e) })); }
  }, [key]);
  useEffect(() => { Promise.resolve().then(reload); }, [reload, version]);
  return s.key === key ? { data: s.data, err: s.err, reload } : { data: null, err: null, reload };
}

/** Runs a save and shows "✓ Saved" or what went wrong beside the button. */
export function useSave() {
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = useCallback(async <T,>(f: () => Promise<T>, ok = "✓ Saved"): Promise<T | undefined> => {
    setBusy(true); setMsg(null);
    try { const r = await f(); setMsg({ text: ok }); return r; } catch (e) { setMsg({ text: errMsg(e), bad: true }); return undefined; } finally { setBusy(false); }
  }, []);
  const mark = msg && <span role="status" className={`text-sm font-semibold ${msg.bad ? "text-[color:var(--p-error-text)]" : "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]"}`}>{msg.text}</span>;
  return { save, busy, mark, clear: () => setMsg(null) };
}
