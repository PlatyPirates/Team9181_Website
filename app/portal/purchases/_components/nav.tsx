// Purchases: which tabs this person has, and the old look's row of them. The new look's are in shell.tsx.
import Link from "next/link";
import { Fragment } from "react";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import type { PurPerm } from "@/lib/purchases";
import type { Waiting } from "@/lib/purchases-server";
import type { PurLink, PurTab } from "./shell";

export function purLinks(can: (p: PurPerm) => boolean, waiting?: Waiting): PurLink[] {
  const approver = can("approve") || can("approve_big") || can("finance_signoff");
  const links: (PurLink & { show: boolean })[] = [
    { key: "home", href: "/portal/purchases", label: "Home", show: true },
    { key: "board", href: "/portal/purchases/board", label: "Board", show: can("view_all") },
    { key: "table", href: "/portal/purchases/table", label: "Table", show: can("view_all") },
    { key: "approvals", href: "/portal/purchases/approvals", label: "Approvals", show: approver, badge: waiting?.approvals },
    { key: "order", href: "/portal/purchases/order", label: "To order", show: can("order"), badge: waiting?.to_order },
    { key: "receiving", href: "/portal/purchases/receiving", label: "Receiving", show: can("receive"), badge: waiting?.to_receive },
    { key: "payback", href: "/portal/purchases/reimbursements", label: "Pay back", show: can("pay_out"), badge: waiting?.to_pay },
    { key: "vendors", href: "/portal/purchases/vendors", label: "Vendors", show: true },
    { key: "prices", href: "/portal/purchases/prices", label: "Prices", show: true },
    { key: "access", href: "/portal/purchases/admin/access", label: "Student access", show: can("grant_access") || can("manage_permissions"), admin: true },
    { key: "permissions", href: "/portal/purchases/admin", label: "Permissions", show: can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/purchases/admin/settings", label: "Settings", show: can("settings"), admin: true },
  ];
  return links.filter((l) => l.show).map(({ key, href, label, badge, admin }) => ({ key, href, label, badge, admin }));
}

/** The old look's row of tabs (a dropdown on phones). */
export function PurNav({ active, links }: { active: PurTab; links: PurLink[] }) {
  return (
    <>
      <MobileTabMenu items={links} active={active} label="Purchases" />
      <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Purchases">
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
