"use client";
// The Tasks look: a band of tabs under the header, a bar along the bottom of a phone, joined buttons and cards.
// Shared by Tasks and Competition. The --t-* colors are in app/globals.css.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export const lbl = "text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--t-muted)]";
export const box = "portal-surface rounded-[14px] border border-[color:var(--t-line)] bg-[color:var(--p-surface)] shadow-[0_1px_2px_rgba(63,15,26,0.06)]";
export const solidBtn = "inline-flex items-center justify-center rounded-xl bg-[color:var(--p-cta-bg)] px-3.5 py-[9px] text-[13px] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
export const h1Cls = "!m-0 font-display text-[30px] font-extrabold leading-tight text-[color:var(--t-title)]";

/** The band of tabs (md and up), and one tab in it. */
export const bandCls = "hidden gap-1 border-b border-[color:var(--t-band-line)] bg-[color:var(--t-band)] px-7 md:flex";
export const tabCls = (on: boolean) => `-mb-px border-b-[3px] px-4 pb-2 pt-[11px] text-sm font-semibold text-[color:var(--p-accent)]! no-underline ${on ? "border-[color:var(--p-accent)]" : "border-transparent opacity-75 hover:opacity-100"}`;

/** The bar along the bottom of a phone, one slot in it, and the slot's label. */
export const barCls = "portal-surface fixed inset-x-0 bottom-0 z-40 grid border-t border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] pb-[env(safe-area-inset-bottom)] md:hidden";
export const slot = "relative flex min-w-0 flex-col items-center gap-0.5 py-2 text-[color:var(--p-accent)] no-underline";
export const slotLabel = (on: boolean) => `max-w-full truncate rounded px-1 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.04em] ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`;

/** The bar's last slot: a menu of the Admin pages. */
export function AdminSlot({ items, on }: { items: { href: string; label: string }[]; on: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  return (
    <div className="relative min-w-0">
      {open && <button type="button" aria-label="Close admin menu" onClick={() => setOpen(false)} className="fixed inset-0 z-0 cursor-default" />}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className={`${slot} z-10 w-full`}>
        <span aria-hidden className="text-lg leading-none">⚙</span><span className={slotLabel(on)}>Admin</span>
      </button>
      {open && (
        <div role="menu" className="portal-surface absolute bottom-full right-1 z-10 mb-2 w-44 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-xl">
          {items.map((i) => (
            <Link key={i.href} role="menuitem" href={i.href} onClick={() => setOpen(false)} aria-current={i.href === path ? "page" : undefined}
              className={`block px-4 py-3 text-sm text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-hint-bg)] ${i.href === path ? "font-bold" : ""}`}>{i.label}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Joined buttons, one picked (Board | List | Timeline). */
export function Seg({ items, active, onPick, label }: { items: { key: string; label: string; href?: string }[]; active: string; onPick?: (k: string) => void; label: string }) {
  const cls = (on: boolean) => `whitespace-nowrap border-r border-[color:var(--t-band-line)] px-3 py-[7px] text-xs font-semibold no-underline last:border-r-0 ${
    on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]!" : "text-[color:var(--p-accent)]! hover:bg-[color:var(--p-hint-bg)]"}`;
  return (
    <div role="group" aria-label={label} className="portal-surface flex max-w-full overflow-x-auto rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)]">
      {items.map((i) => i.href
        ? <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined} className={cls(i.key === active)}>{i.label}</Link>
        : <button key={i.key} type="button" aria-pressed={i.key === active} onClick={() => onPick?.(i.key)} className={cls(i.key === active)}>{i.label}</button>)}
    </div>
  );
}
