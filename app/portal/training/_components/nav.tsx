// Training tabs (server component: counts waiting sign-offs for the badge).
import { MobileTabMenu } from "@/components/portal/MobileTabMenu";
import Link from "next/link";
import { Fragment } from "react";
import { createClient } from "@/utils/supabase/server";
import { AdminTabsLabel } from "@/app/portal/sponsors/_components/ui";
import { canSeeOthers, canWrite, type TrnContext } from "@/lib/training";

export type TrnTab = "home" | "catalog" | "mine" | "manage" | "tracks" | "signoff" | "assign" | "people" | "badges" | "areas" | "permissions" | "settings";

export async function TrnNav({ active, ctx, review }: { active: TrnTab; ctx: TrnContext; review?: number }) {
  let waiting = 0;
  if (ctx.can("signoff")) {
    const { data } = await (await createClient()).rpc("trn_signoff_queue");
    waiting = Array.isArray(data) ? data.length : 0;
  }
  const links: { key: TrnTab; href: string; label: string; show: boolean; badge?: number; admin?: boolean }[] = [
    { key: "home", href: "/portal/training", label: "My training", show: ctx.can("take") },
    { key: "catalog", href: "/portal/training/catalog", label: "Catalog", show: true },
    { key: "mine", href: "/portal/training/progress/me", label: "My progress", show: ctx.can("take") },
    { key: "manage", href: "/portal/training/manage", label: "Write", show: canWrite(ctx), badge: review },
    { key: "tracks", href: "/portal/training/tracks", label: "Tracks", show: ctx.can("publish") },
    { key: "signoff", href: "/portal/training/signoff", label: "Sign-off", show: ctx.can("signoff"), badge: waiting },
    { key: "assign", href: "/portal/training/assign", label: "Assign", show: ctx.can("assign") },
    { key: "people", href: "/portal/training/progress", label: ctx.can("progress") ? "Progress" : "My students", show: canSeeOthers(ctx) },
    { key: "badges", href: "/portal/training/badges", label: "Badges", show: ctx.can("badges"), admin: true },
    { key: "areas", href: "/portal/training/admin/areas", label: "Areas", show: ctx.can("manage_areas"), admin: true },
    { key: "permissions", href: "/portal/training/admin", label: "Permissions", show: ctx.can("manage_permissions"), admin: true },
    { key: "settings", href: "/portal/training/admin/settings", label: "Settings", show: ctx.can("settings"), admin: true },
  ];
  const shown = links.filter((l) => l.show);
  return (
    <>
    <MobileTabMenu items={shown} active={active} label="Training" />
    <nav className="mt-6 hidden flex-wrap gap-1.5 border-b border-[color:var(--p-border)] pb-3 sm:flex" aria-label="Training">
      {shown.map((l, i) => (
        <Fragment key={l.key}>
          {l.admin && !shown[i - 1]?.admin && <AdminTabsLabel />}
          <Link
            href={l.href}
            aria-current={l.key === active ? "page" : undefined}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-[0.12em] ${
              l.key === active
                ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"
            }`}
          >
            {l.label}
            {!!l.badge && <span className="rounded-full bg-[#b91c1c] px-1.5 text-[0.6rem] text-white">{l.badge}</span>}
          </Link>
        </Fragment>
      ))}
    </nav>
    </>
  );
}

