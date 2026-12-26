"use client";
// Scouting's portal pages: the tabs, and what every page shares.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import type { SctPerm } from "@/lib/scouting";
import { errorBox, muted } from "@/app/portal/inventory/_components/ui";

export interface EventRow { id: string; name: string; code: string | null; starts: string | null; ends: string | null; pack: string | null; active: boolean; teams: number; matches: number; entries: number }
export interface PackRow { id: string; name: string; season: number; version: number; updated: string; /** The draft has changes nobody has published. */ changed: boolean }
export interface DeviceRow { id: string; name: string; paired: boolean; seen: string | null; code: string | null }
interface Boot { perms: SctPerm[]; events: EventRow[]; packs: PackRow[]; devices: DeviceRow[] | null }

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
  const value = useMemo<Shared | null>(() => (boot ? { boot, can: (p) => boot.perms.includes(p), reload, version } : null), [boot, reload, version]);
  if (!value) {
    return (
      <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
        <h1 className="font-display text-3xl font-extrabold text-[color:var(--p-text)]">Scouting</h1>
        {err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>{boot === null ? "Scouting isn't turned on for your account. Ask a Lead." : "Loading…"}</p>}
      </main>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const BASE = "/portal/scouting";
const TABS: { key: string; label: string; perm: SctPerm; admin?: boolean }[] = [
  { key: "", label: "Overview", perm: "open_app" }, { key: "teams", label: "Teams", perm: "see_data" }, { key: "data", label: "Data", perm: "see_data" }, { key: "event", label: "Events", perm: "manage_event", admin: true },
  { key: "packs", label: "Season packs", perm: "packs", admin: true }, { key: "tablets", label: "Tablets", perm: "tablets", admin: true }, { key: "access", label: "Permissions", perm: "manage_permissions", admin: true },
];

export function Page({ title, sub, actions, need, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; need?: SctPerm; children: ReactNode }) {
  const { can } = useScouting();
  const at = usePathname().slice(BASE.length + 1).split("/")[0] ?? "";
  const tabs = TABS.filter((t) => can(t.perm)).map((t) => ({ ...t, href: t.key ? `${BASE}/${t.key}` : BASE }));
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
      <nav aria-label="Scouting" className="hidden flex-wrap gap-1 border-b border-[color:var(--p-border-strong)] sm:flex">
        {tabs.map((t) => (
          <Link key={t.key} href={t.href} aria-current={t.key === at ? "page" : undefined}
            className={`-mb-px border-b-[3px] px-4 py-2 text-sm font-semibold no-underline ${t.key === at ? "border-[color:var(--p-accent)]" : "border-transparent opacity-75 hover:opacity-100"}`}>{t.label}</Link>
        ))}
      </nav>
      <MobileTabMenu items={tabs} active={at} label="Scouting" />
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><h1 className="mb-0 font-display text-3xl font-extrabold text-[color:var(--p-text)]">{title}</h1>{sub && <p className={`mb-0 mt-1 max-w-2xl ${muted}`}>{sub}</p>}</div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="mt-5">{need && !can(need) ? <p className={muted}>You don&apos;t have permission to open this page.</p> : children}</div>
    </main>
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
