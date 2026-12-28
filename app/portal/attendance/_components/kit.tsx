// The pieces Attendance's pages are built from: the shared ones in ui.tsx (Team Events uses those too),
// with cards, buttons and pickers that match Tasks, Inventory and Documentation.
import Link from "next/link";
import type { ReactNode } from "react";
import { box, solidBtn } from "@/components/portal/look-classes";

export * from "./ui";
export const panel = `${box} p-4`;
export const btnCta = `${solidBtn} no-underline`;

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className={panel}>
      <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--p-text-muted)]">{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold tabular-nums text-[color:var(--p-text)]">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-[color:var(--p-text-faint)]">{sub}</div>}
    </div>
  );
}

/** Joined buttons of links for picking a range or view. Wraps when there are more than fit. */
export function Choices({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="portal-surface inline-flex max-w-full flex-wrap overflow-hidden rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)]">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined}
          className={`-mb-px -mr-px border-b border-r border-[color:var(--t-band-line)] px-3 py-[7px] text-xs font-semibold no-underline ${
            i.key === active ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]!" : "text-[color:var(--p-accent)]! hover:bg-[color:var(--p-hint-bg)]"}`}>
          {i.label}
        </Link>
      ))}
    </div>
  );
}
