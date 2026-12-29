"use client";
// Team Events' new look: a band of tabs and a phone bar, laid out like Tasks, Calendar and Documentation (components/portal/look).
// data-evt-look is what ui.tsx goes by for its buttons, cards and fields. nav.tsx works out which tabs this person has.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import LookButton from "@/app/portal/calendar/LookButton";
import { EVT_LOOK_COOKIE } from "@/lib/events-look";

export type EvtTab = "home" | "mine" | "pitches" | "impact" | "permissions" | "settings";
export interface EvtLink { key: EvtTab; href: string; label: string; badge?: number; admin?: boolean }

const Count = ({ n = 0 }: { n?: number }) => (n > 0 ? <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/** The band of tabs under the portal header (md and up). The Admin pages slide out beside the Admin tab. */
function DesktopNav({ links, active }: { links: EvtLink[]; active: EvtTab }) {
  const admin = links.filter((l) => l.admin);
  const onAdmin = admin.some((l) => l.key === active);
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? onAdmin;
  useEffect(() => () => setPicked(null), []); // Next keeps a page you leave, so it's put back as it was
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Team Events">
      {links.filter((l) => !l.admin).map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={tabCls(l.key === active)}>{l.label}<Count n={l.badge} /></Link>
      ))}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(onAdmin)}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={active} items={admin} /></div>
        </div>
      )}
      <LookButton look="new" cookie={EVT_LOOK_COOKIE} className="ml-auto self-center rounded-[9px] border border-[color:var(--t-band-line)] px-2.5 py-1 text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60" />
    </nav>
  );
}

const ICONS: Record<EvtTab | "more", ReactNode> = {
  home: <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  mine: <><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  pitches: <><path d="M9 17.5h6M10 20.5h4" /><path d="M8.7 14.5a6 6 0 1 1 6.6 0c-.5.4-.8 1-.8 1.6h-5c0-.6-.3-1.2-.8-1.6z" /></>,
  impact: <path d="M4 4v16h16M8 15l3.5-4.5 3 2.5L20 7" />,
  permissions: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;

/** A phone's bar along the bottom. More holds the Admin pages and the switch back to the old look. */
function BottomNav({ links, active }: { links: EvtLink[]; active: EvtTab }) {
  const [open, setOpen] = useState(false);
  useEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const bar = links.filter((l) => !l.admin);
  const more = links.filter((l) => l.admin);
  const row = "block w-full px-4 py-3 text-left text-sm text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)]";
  const dot = (n = 0) => n > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{n} waiting</span></span>;
  return (
    <nav aria-label="Team Events" className={barCls} style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}>
      {bar.map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={slot}>
          <Icon name={l.key} /><span className={slotLabel(l.key === active)}>{l.label}</span>{dot(l.badge)}
        </Link>
      ))}
      <div className="relative min-w-0">
        {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
          <Icon name="more" /><span className={slotLabel(more.some((l) => l.key === active))}>More</span>
        </button>
        {open && (
          <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
            {more.map((l) => (
              <Link key={l.key} role="menuitem" href={l.href} onClick={() => setOpen(false)} aria-current={l.key === active ? "page" : undefined} className={`${row} ${l.key === active ? "font-bold" : ""}`}>{l.label}</Link>
            ))}
            <LookButton look="new" cookie={EVT_LOOK_COOKIE} role="menuitem" className={`${row} ${more.length ? "border-t border-[color:var(--p-border)]" : ""}`} />
          </div>
        )}
      </div>
    </nav>
  );
}

/** Tabs, then the page. */
export function EvtShell({ links, active, title, sub, actions, body, children }: { links: EvtLink[]; active: EvtTab; title: ReactNode; sub?: ReactNode; actions?: ReactNode; body?: string; children: ReactNode }) {
  return (
    <div data-evt-look="new">
      <DesktopNav links={links} active={active} />
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-[1_1_18rem]"><h1 className={`${h1Cls} break-words`}>{title}</h1>{sub && <div className="max-w-3xl text-[13.5px] text-[color:var(--t-muted)]">{sub}</div>}</div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
        <div className={`min-w-0 [&>*:first-child]:mt-0 ${body ?? ""}`}>{children}</div>
      </main>
      <BottomNav links={links} active={active} />
    </div>
  );
}
