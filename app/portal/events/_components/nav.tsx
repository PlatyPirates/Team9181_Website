// Team Events: which tabs this person has, and the old look's row of them. The new look's are in shell.tsx.
import Link from "next/link";
import { Fragment } from "react";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import { needsMe } from "@/lib/events-server";
import type { EvtContext } from "@/lib/events";
import type { EvtLink, EvtTab } from "./shell";

export async function eventLinks(ctx: EvtContext): Promise<EvtLink[]> {
  const n = await needsMe(ctx).catch(() => ({ parentOks: 0, reflections: 0, pitches: 0, wrapups: 0, orders: 0 }));
  const links: (EvtLink & { show: boolean })[] = [
    { key: "home", href: "/portal/events", label: "Upcoming", show: true },
    { key: "mine", href: "/portal/events/me", label: ctx.can("use") ? "My events" : "My students", show: true, badge: n.parentOks + n.reflections + n.wrapups + n.orders },
    { key: "pitches", href: "/portal/events/pitches", label: ctx.can("approve_pitches") ? "Pitches" : "My pitches", show: ctx.can("pitch") || ctx.can("approve_pitches"), badge: n.pitches },
    { key: "impact", href: "/portal/events/impact", label: "Impact log", show: ctx.can("use") },
    { key: "permissions", href: "/portal/events/admin", label: "Permissions", show: ctx.can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/events/admin/settings", label: "Settings", show: ctx.can("settings"), admin: true },
  ];
  return links.filter((l) => l.show).map(({ key, href, label, badge, admin }) => ({ key, href, label, badge, admin }));
}

/** The old look's row of tabs (a dropdown on phones). */
export function EvtNav({ active, links }: { active: EvtTab; links: EvtLink[] }) {
  return (
    <>
      <MobileTabMenu items={links} active={active} label="Team Events" />
      <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Team Events">
        {links.map((l, i) => (
          <Fragment key={l.key}>
            {l.admin && !links[i - 1]?.admin && <AdminTabsLabel />}
            <Link href={l.href} aria-current={l.key === active ? "page" : undefined}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
                l.key === active ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"}`}>
              {l.label}
              {!!l.badge && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{l.badge}</span>}
            </Link>
          </Fragment>
        ))}
      </nav>
    </>
  );
}
