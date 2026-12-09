// Phone version of an app's row of tabs: one dropdown showing the current tab.
// Server-safe (a <details> element, no client JS). Pair it with the app's
// desktop <nav>, which gets `hidden sm:flex`.
import Link from "next/link";
import { Fragment } from "react";

export interface MobileTab { key: string; href: string; label: string; badge?: number; admin?: boolean }

export function MobileTabMenu({ items, active, label }: { items: MobileTab[]; active: string; label: string }) {
  const current = items.find((l) => l.key === active) ?? items[0];
  if (!current) return null;
  const others = items.reduce((n, l) => n + (l.key !== current.key ? l.badge ?? 0 : 0), 0);
  return (
    // Keyed by tab so it closes again after navigating to another tab.
    <details key={active} className="group relative mt-5 sm:hidden">
      <summary aria-label={`${label}: ${current.label}`}
        className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-cta-bg)] px-4 py-2.5 font-mono text-sm uppercase tracking-[0.12em] text-[color:var(--p-cta-text)] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{current.label}</span>
          {!!current.badge && <Badge n={current.badge} />}
          {others > 0 && <span className="size-2 shrink-0 rounded-full bg-[#b91c1c]" title={`${others} waiting on other tabs`} />}
        </span>
        <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </summary>
      <nav aria-label={label} className="portal-surface absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
        {items.map((l, i) => (
          <Fragment key={l.key}>
            {l.admin && !items[i - 1]?.admin && (
              <div className="mt-1 border-t border-[color:var(--p-border)] px-4 pb-1 pt-2 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-[color:var(--p-text-faint)]">Admin</div>
            )}
            <Link href={l.href} aria-current={l.key === active ? "page" : undefined}
              className={`flex items-center justify-between gap-3 px-4 py-2.5 font-mono text-sm uppercase tracking-[0.12em] no-underline ${
                l.key === active ? "bg-[color:var(--p-hint-bg)] font-bold text-[color:var(--p-text)]" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
              }`}>
              {l.label}
              {!!l.badge && <Badge n={l.badge} />}
            </Link>
          </Fragment>
        ))}
      </nav>
    </details>
  );
}

function Badge({ n }: { n: number }) {
  return <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.65rem] text-white">{n}</span>;
}
