// Every Purchases page: its tabs, heading and content, in the look picked on this device.
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { Choices as NewChoices } from "@/app/portal/attendance/_components/kit";
import LookButton from "@/app/portal/calendar/LookButton";
import type { PurPerm } from "@/lib/purchases";
import { PUR_LOOK_COOKIE, asPurLook } from "@/lib/purchases-look";
import type { Waiting } from "@/lib/purchases-server";
import { PurNav, purLinks } from "./nav";
import { PurShell, type PurTab } from "./shell";
import { PageHead, muted } from "./ui";

const getPurLook = async () => asPurLook((await cookies()).get(PUR_LOOK_COOKIE)?.value);

export default async function PurPage({ active, ctx, waiting, over, body, title, sub, actions, children }: {
  /** The tab that's picked. A page inside a tab (a purchase, a form) names the tab it belongs to. */
  active: PurTab;
  ctx: { can: (p: PurPerm) => boolean };
  waiting?: Waiting;
  /** Old look only: the small line above the title. */
  over: string;
  /** New look only: how wide the content gets, for forms. */
  body?: string;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const links = purLinks(ctx.can, waiting);
  if ((await getPurLook()) === "new") {
    return <PurShell links={links} active={active} title={title} sub={sub} actions={actions} body={body}>{children}</PurShell>;
  }
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <div className="relative z-10 -mb-5 flex justify-end">
        <LookButton look="classic" cookie={PUR_LOOK_COOKIE} className={`h-5 shrink-0 text-xs underline hover:text-[color:var(--p-accent)] ${muted}`} />
      </div>
      <PageHead eyebrowText={over} title={title} actions={actions}>{sub}</PageHead>
      <PurNav active={active} links={links} />
      {children}
    </main>
  );
}

/** Links for picking a season or view, in either look. */
export async function Choices({ items, active, label, size = "px-2 py-0.5" }: { items: { key: string; label: string; href: string }[]; active: string; label: string; size?: string }) {
  if ((await getPurLook()) === "new") return <nav aria-label={label}><NewChoices items={items} active={active} /></nav>;
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2 text-sm">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined}
          className={`rounded ${size} ${i.key === active ? "bg-[color:var(--p-hint-bg)] font-semibold text-[color:var(--p-accent)]" : muted}`}>{i.label}</Link>
      ))}
    </nav>
  );
}
