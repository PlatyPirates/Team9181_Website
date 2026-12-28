"use client";
// Attendance's band of tabs and phone bar, laid out like Tasks, Inventory and Documentation (components/portal/look).
// The pages are drawn on the server; nav.tsx works out which tabs this person has.
import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";

export type AttTab = "home" | "board" | "requests" | "away" | "me" | "people" | "metrics" | "kiosks" | "permissions" | "settings";
export interface AttLink { key: AttTab; href: string; label: string; badge?: number; admin?: boolean }

const Count = ({ n = 0 }: { n?: number }) => (n > 0 ? <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/** The band of tabs under the portal header (md and up). The Admin pages slide out beside the Admin tab. */
function DesktopNav({ links, active }: { links: AttLink[]; active: AttTab }) {
  const admin = links.filter((l) => l.admin);
  const onAdmin = admin.some((l) => l.key === active);
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? onAdmin;
  useEffect(() => () => setPicked(null), []); // Next keeps a page you leave, so it's put back as it was
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Attendance / Hours">
      {links.filter((l) => !l.admin).map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={tabCls(l.key === active)}>{l.label}<Count n={l.badge} /></Link>
      ))}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(onAdmin)}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={active} items={admin} /></div>
        </div>
      )}
    </nav>
  );
}

const ICONS: Record<AttTab | "more", ReactNode> = {
  home: <path d="m3 11 9-8 9 8M5.5 9.5V20h5v-6h3v6h5V9.5" />,
  board: <path d="M4 20h16M6.5 20v-7M12 20V5M17.5 20v-10" />,
  me: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  requests: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  away: <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M9.5 13.5l5 4M14.5 13.5l-5 4" /></>,
  people: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>,
  metrics: <path d="M4 4v16h16M8 15l3.5-4.5 3 2.5L20 7" />,
  kiosks: <><rect x="4" y="4" width="16" height="12" rx="1.5" /><path d="M9 20h6M12 16v4" /></>,
  permissions: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;

/** The order on a phone: the pages people open most come first, the rest go in More. */
const PHONE: AttTab[] = ["home", "board", "me", "requests", "away", "people", "metrics", "kiosks", "permissions", "settings"];
const SLOTS = 5;

function BottomNav({ links, active }: { links: AttLink[]; active: AttTab }) {
  const [open, setOpen] = useState(false);
  useEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const all = PHONE.flatMap((k) => links.filter((l) => l.key === k));
  const bar = all.length <= SLOTS ? all : all.slice(0, SLOTS - 1);
  const more = all.slice(bar.length);
  const dot = (n = 0) => n > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{n} waiting</span></span>;
  return (
    <nav aria-label="Attendance / Hours" className={barCls} style={{ gridTemplateColumns: `repeat(${bar.length + (more.length ? 1 : 0)}, minmax(0, 1fr))` }}>
      {bar.map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={slot}>
          <Icon name={l.key} /><span className={slotLabel(l.key === active)}>{l.key === "requests" ? "Requests" : l.label}</span>{dot(l.badge)}
        </Link>
      ))}
      {more.length > 0 && (
        <div className="relative min-w-0">
          {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
            <Icon name="more" /><span className={slotLabel(more.some((l) => l.key === active))}>More</span>
          </button>
          {open && (
            <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
              {more.map((l, i) => (
                <Fragment key={l.key}>
                  {l.admin && i > 0 && !more[i - 1].admin && (
                    <div className="mt-1 border-t border-[color:var(--p-border)] px-4 pb-1 pt-2 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-faint)]">Admin</div>
                  )}
                  <Link role="menuitem" href={l.href} onClick={() => setOpen(false)} aria-current={l.key === active ? "page" : undefined}
                    className={`block px-4 py-3 text-sm text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)] ${l.key === active ? "font-bold" : ""}`}>{l.label}</Link>
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}
    </nav>
  );
}

/** Tabs, then the page. */
export function AttShell({ links, active, title, sub, actions, children }: { links: AttLink[]; active: AttTab; title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <>
      <DesktopNav links={links} active={active} />
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-[1_1_18rem]"><h1 className={`${h1Cls} break-words`}>{title}</h1>{sub && <div className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </main>
      <BottomNav links={links} active={active} />
    </>
  );
}
