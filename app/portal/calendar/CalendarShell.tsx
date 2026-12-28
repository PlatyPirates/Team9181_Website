"use client";
// The Calendar's new look: a band of tabs and a phone bar, laid out like Tasks, Inventory and Documentation
// (components/portal/look). data-cal-look is what styles.ts and app/globals.css go by for its buttons, cards and grid.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import type { CalendarLink, CalendarTab } from "./CalendarNav";
import LookButton from "./LookButton";

interface NavProps { links: CalendarLink[]; active: CalendarTab }

/** The band of tabs under the portal header (md and up). The Admin pages slide out beside the Admin tab. */
function DesktopNav({ links, active }: NavProps) {
  const admin = links.filter((l) => l.admin);
  const onAdmin = admin.some((l) => l.key === active);
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? onAdmin;
  useEffect(() => () => setPicked(null), []); // Next keeps a page you leave, so it's put back as it was
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Calendar">
      {links.filter((l) => !l.admin).map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={tabCls(l.key === active)}>
          {l.label}
          {!!l.badge && <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{l.badge > 99 ? "99+" : l.badge}<span className="sr-only"> waiting</span></span>}
        </Link>
      ))}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(onAdmin)}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={active} items={admin} /></div>
        </div>
      )}
      <LookButton look="new" className="ml-auto self-center rounded-[9px] border border-[color:var(--t-band-line)] px-2.5 py-1 text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60" />
    </nav>
  );
}

const ICONS: Partial<Record<CalendarTab | "more", ReactNode>> = {
  calendar: <><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  requests: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: CalendarTab | "more" }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name]}</svg>;

/** A phone's bar along the bottom. More holds the Admin pages and the switch back to the old look. */
function BottomNav({ links, active }: NavProps) {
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
  return (
    <nav aria-label="Calendar" className={barCls} style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}>
      {bar.map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={slot}>
          <Icon name={l.key} /><span className={slotLabel(l.key === active)}>{l.key === "settings" ? "Settings" : l.label}</span>
          {!!l.badge && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{l.badge} waiting</span></span>}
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
            <LookButton look="new" role="menuitem" className={`${row} ${more.length ? "border-t border-[color:var(--p-border)]" : ""}`} />
          </div>
        )}
      </div>
    </nav>
  );
}

/** The title, a line about the page, and its buttons on the right. */
export function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-[1_1_10rem]"><h1 className={`${h1Cls} break-words`}>{title}</h1>{sub && <div className="grid max-w-3xl gap-1 text-[13.5px] [&>p]:m-0 text-[color:var(--t-muted)]">{sub}</div>}</div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Tabs, then the page. */
export default function CalendarShell({ links, active, title, sub, actions, children }: NavProps & { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div data-cal-look="new">
      <DesktopNav links={links} active={active} />
      <main className="min-w-0 px-4 py-5 pb-32 text-[color:var(--p-text)] md:px-7 md:py-[22px] md:pb-12">
        {title && <PageHead title={title} sub={sub} actions={actions} />}
        {children}
      </main>
      <BottomNav links={links} active={active} />
    </div>
  );
}
