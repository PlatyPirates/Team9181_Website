"use client";
// Purchases' new look: a band of tabs and a phone bar, laid out like Tasks, Calendar and Team Events (components/portal/look).
// data-app-look is what sponsors/_components/ui.tsx goes by for buttons, cards and fields. nav.tsx works out which tabs this person has.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Seg, bandCls, barCls, h1Cls, slot, slotLabel, tabCls } from "@/components/portal/look";
import LookButton from "@/app/portal/calendar/LookButton";
import { PUR_LOOK_COOKIE } from "@/lib/purchases-look";

export type PurTab = "home" | "board" | "table" | "approvals" | "order" | "receiving" | "payback" | "vendors" | "prices" | "access" | "permissions" | "settings";
export interface PurLink { key: PurTab; href: string; label: string; badge?: number; admin?: boolean }

const Count = ({ n = 0 }: { n?: number }) => (n > 0 ? <span className="ml-1.5 rounded-full bg-[color:var(--p-cta-bg)] px-1.5 py-px text-[11px] font-bold text-[color:var(--p-cta-text)]">{n > 99 ? "99+" : n}<span className="sr-only"> waiting</span></span> : null);

/** The band of tabs under the portal header (md and up). The Admin pages slide out beside the Admin tab. */
function DesktopNav({ links, active }: { links: PurLink[]; active: PurTab }) {
  const admin = links.filter((l) => l.admin);
  const onAdmin = admin.some((l) => l.key === active);
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? onAdmin;
  useEffect(() => () => setPicked(null), []); // Next keeps a page you leave, so it's put back as it was
  return (
    <nav className={`${bandCls} flex-wrap`} aria-label="Purchases">
      {links.filter((l) => !l.admin).map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={tabCls(l.key === active)}>{l.label}<Count n={l.badge} /></Link>
      ))}
      {admin.length > 0 && <button type="button" aria-expanded={open} onClick={() => setPicked(!open)} className={tabCls(onAdmin)}>Admin</button>}
      {admin.length > 0 && (
        <div inert={!open} className={`self-center overflow-hidden transition-[max-width,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? "max-w-[28rem] opacity-100" : "max-w-0 opacity-0"}`}>
          <div className="w-max py-1"><Seg label="Admin" active={active} items={admin} /></div>
        </div>
      )}
      <LookButton look="new" cookie={PUR_LOOK_COOKIE} className="ml-auto self-center rounded-[9px] border border-[color:var(--t-band-line)] px-2.5 py-1 text-xs font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60" />
    </nav>
  );
}

const ICONS: Partial<Record<PurTab, ReactNode>> & { more: ReactNode } = {
  home: <><path d="M4 5h2.2l2 10.5h9.6L20 8H7" /><circle cx="9.5" cy="19.5" r="1.3" /><circle cx="16.5" cy="19.5" r="1.3" /></>,
  board: <><rect x="4" y="4.5" width="4.5" height="15" rx="1" /><rect x="10" y="4.5" width="4.5" height="10" rx="1" /><rect x="16" y="4.5" width="4.5" height="12.5" rx="1" /></>,
  table: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 10h16M4 14.5h16M10 10v9" /></>,
  approvals: <><circle cx="12" cy="12" r="8.5" /><path d="M8 12.3l2.7 2.7L16 9.5" /></>,
  order: <><rect x="5.5" y="4.5" width="13" height="16" rx="2" /><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6" /></>,
  receiving: <><path d="M4 8l8-4 8 4v8.5l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8.5" /></>,
  payback: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /></>,
  vendors: <path d="M4 10l1.5-5.5h13L20 10M5.5 10v9.5h13V10M4 10h16M10 19.5v-5h4v5" />,
  prices: <><path d="M4 4.5h7l9 9-6.5 6.5-9-9z" /><path d="M8 8.5h.01" strokeWidth={3} /></>,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{ICONS[name] ?? ICONS.more}</svg>;

/** What gets a slot in a phone's bar, first to last: the pages where something waits come before the lists. */
const BAR_FIRST: PurTab[] = ["home", "approvals", "order", "receiving", "payback", "board", "table", "vendors", "prices"];
const BAR_SLOTS = 4;

/** A phone's bar along the bottom. More holds the other tabs, the Admin pages and the switch back to the old look. */
function BottomNav({ links, active }: { links: PurLink[]; active: PurTab }) {
  const [open, setOpen] = useState(false);
  useEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const bar = BAR_FIRST.flatMap((k) => links.filter((l) => l.key === k)).slice(0, BAR_SLOTS);
  const more = links.filter((l) => !bar.includes(l));
  const hidden = more.reduce((s, l) => s + (l.badge ?? 0), 0);
  const row = "block w-full px-4 py-3 text-left text-sm text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)]";
  const dot = (n = 0) => n > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[#b91c1c]"><span className="sr-only">{n} waiting</span></span>;
  return (
    <nav aria-label="Purchases" className={barCls} style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}>
      {bar.map((l) => (
        <Link key={l.key} href={l.href} aria-current={l.key === active ? "page" : undefined} className={slot}>
          <Icon name={l.key} /><span className={slotLabel(l.key === active)}>{l.label}</span>{dot(l.badge)}
        </Link>
      ))}
      <div className="relative min-w-0">
        {open && <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
          <Icon name="more" /><span className={slotLabel(more.some((l) => l.key === active))}>More</span>{dot(hidden)}
        </button>
        {open && (
          <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-48 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
            {more.map((l) => (
              <Link key={l.key} role="menuitem" href={l.href} onClick={() => setOpen(false)} aria-current={l.key === active ? "page" : undefined} className={`${row} ${l.key === active ? "font-bold" : ""}`}>{l.label}<Count n={l.badge} /></Link>
            ))}
            <LookButton look="new" cookie={PUR_LOOK_COOKIE} role="menuitem" className={`${row} ${more.length ? "border-t border-[color:var(--p-border)]" : ""}`} />
          </div>
        )}
      </div>
    </nav>
  );
}

/** Tabs, then the page. */
export function PurShell({ links, active, title, sub, actions, body, children }: { links: PurLink[]; active: PurTab; title: ReactNode; sub?: ReactNode; actions?: ReactNode; body?: string; children: ReactNode }) {
  return (
    <div data-app-look="new">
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
