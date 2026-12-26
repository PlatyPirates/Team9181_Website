"use client";
// The Settings app's tabs and search box, laid out like Tasks, Competition and Documentation.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import PortalIcon from "@/components/PortalIcon";
import { bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import { appInfo, findSettings, permissionApps, settingsApps, settingsFor, type Access } from "@/lib/settings";

export type SettingsTab = "notifications" | "mine" | "apps" | "permissions";
const BASE = "/portal/settings";

const ICONS: Record<SettingsTab, ReactNode> = {
  notifications: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />,
  mine: <><circle cx="12" cy="8.5" r="3.5" /><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" /></>,
  apps: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  permissions: <><circle cx="8" cy="12" r="4" /><path d="M12 12h9M17 12v4M20 12v3" /></>,
};

export default function SettingsShell({ access, tab, title, sub, actions, children }: {
  access: Access; tab: SettingsTab; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  const tabs: { key: SettingsTab; href: string; label: string; short: string }[] = [
    { key: "notifications", href: BASE, label: "My Notifications", short: "Alerts" },
    { key: "mine", href: `${BASE}/mine`, label: "My settings", short: "Mine" },
    ...(settingsApps(access).length ? [{ key: "apps" as const, href: `${BASE}/apps`, label: "App settings", short: "Apps" }] : []),
    ...(permissionApps(access).length ? [{ key: "permissions" as const, href: `${BASE}/permissions`, label: "Permissions", short: "Access" }] : []),
  ];
  return (
    <>
      <nav className={bandCls} aria-label="Settings">
        {tabs.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === tab ? "page" : undefined} className={tabCls(t.key === tab)}>{t.label}</Link>)}
        <div className="ml-auto w-64 self-center py-1"><Find access={access} /></div>
      </nav>
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        <div className="mx-auto max-w-[1400px]">
          <div className="mb-4 md:hidden"><Find access={access} /></div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <h1 className={h1Cls}>{title}</h1>
              {sub && <p className="!m-0 max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</p>}
            </div>
            {actions}
          </div>
          {children}
        </div>
      </main>
      <nav aria-label="Settings" className={`${barCls} ${["grid-cols-2", "grid-cols-3", "grid-cols-4"][tabs.length - 2]}`}>
        {tabs.map((t) => (
          <Link key={t.key} href={t.href} aria-label={t.label} aria-current={t.key === tab ? "page" : undefined} className={slot}>
            <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[t.key]}</svg>
            <span className={slotLabel(t.key === tab)}>{t.short}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Find a setting: only lists what this person can change, and opens it. */
function Find({ access }: { access: Access }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const all = useMemo(() => settingsFor(access), [access]);
  const hits = findSettings(all, q);
  const show = open && q.trim() !== "";
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const done = () => { setOpen(false); setQ(""); };
  return (
    <div ref={box} role="search" className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <input type="search" value={q} placeholder="Find a setting" aria-label="Find a setting" autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((n) => (hits.length ? (n + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length : 0)); }
          else if (e.key === "Enter" && hits[at]) { e.preventDefault(); router.push(hits[at].href); done(); }
        }}
        className="portal-surface w-full rounded-[10px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3 py-1.5 text-sm text-[color:var(--p-text)]" />
      {show && (
        <div className="portal-surface absolute right-0 top-full z-40 mt-1 max-h-[70vh] w-full min-w-0 overflow-y-auto rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl md:w-96">
          <p className="sr-only" role="status">{hits.length ? `${hits.length} found` : "Nothing found"}</p>
          {hits.map((h, i) => {
            const app = appInfo(h.app);
            return (
              <Link key={`${h.tab}:${h.app}:${h.label}`} href={h.href} onClick={done} onPointerEnter={() => setAt(i)}
                className={`flex items-center gap-3 px-3 py-2 text-[color:var(--p-text)]! no-underline ${i === at ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
                <AppChip app={app.key} size={28} />
                <span className="min-w-0"><b className="block text-sm font-semibold leading-tight">{h.label}</b><span className="text-xs text-[color:var(--t-muted)]">{app.title} · {h.tab}</span></span>
              </Link>
            );
          })}
          {!hits.length && <p className="!m-0 px-3 py-2 text-sm text-[color:var(--t-muted)]">Nothing you can change matches that.</p>}
        </div>
      )}
    </div>
  );
}

/** An app's icon on its color. */
export function AppChip({ app, size = 30 }: { app: string; size?: number }) {
  const a = appInfo(app);
  return <span aria-hidden style={{ width: size, height: size }} className={`grid shrink-0 place-items-center rounded-lg ${a.color}`}><PortalIcon name={a.icon} className="size-[58%]" /></span>;
}
