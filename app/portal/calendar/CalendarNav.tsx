import Link from "next/link";
import { Fragment } from "react";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import { MobileTabMenu, type MobileTab } from "@/components/portal/MobileTabMenu";
import type { CalendarPermission } from "@/lib/calendar/types";

export type CalendarTab = "calendar" | "requests" | "settings" | "permissions" | "categories" | "groups";
export interface CalendarLink extends MobileTab { key: CalendarTab }

/** The Calendar's tabs this person has; admin tabs only for people with the boxes. */
export function calendarLinks(perms: CalendarPermission[], pending: number): CalendarLink[] {
  const links: (CalendarLink & { need?: CalendarPermission })[] = [
    { key: "calendar", href: "/portal/calendar", label: "Calendar" },
    { key: "requests", href: "/portal/calendar/requests", label: "Requests", badge: pending, need: "approve_requests" },
    { key: "settings", href: "/portal/calendar/settings", label: "Subscribe & settings" },
    { key: "permissions", href: "/portal/calendar/admin/permissions", label: "Permissions", admin: true, need: "manage_permissions" },
    { key: "categories", href: "/portal/calendar/admin/categories", label: "Categories", admin: true, need: "manage_categories" },
    { key: "groups", href: "/portal/calendar/admin/groups", label: "Groups", admin: true, need: "manage_groups" },
  ];
  return links.filter((l) => !l.need || perms.includes(l.need));
}

/** The old look's row of tabs (a dropdown on phones). The new look's are in CalendarShell. */
export default function CalendarNav({ items, active }: { items: CalendarLink[]; active: CalendarTab }) {
  return (
    <>
      <MobileTabMenu items={items} active={active} label="Calendar sections" />
      <nav className="mt-6 hidden flex-wrap gap-2 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Calendar sections">
        {items.map((l, i) => (
          <Fragment key={l.key}>
            {l.admin && !items[i - 1]?.admin && <AdminTabsLabel />}
            <Link href={l.href} aria-current={l.key === active ? "page" : undefined}
              className={`rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.14em] no-underline ${
                l.key === active
                  ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                  : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]"}`}>
              {l.label}
              {!!l.badge && <span className="ml-1.5 rounded-full bg-[color:var(--p-chip-bg)] px-1.5 text-[color:var(--p-chip-text)]">{l.badge}</span>}
            </Link>
          </Fragment>
        ))}
      </nav>
    </>
  );
}
