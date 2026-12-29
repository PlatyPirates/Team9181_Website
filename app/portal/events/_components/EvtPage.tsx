// Every Team Events page: its tabs, heading and content, in the look picked on this device.
import { cookies } from "next/headers";
import type { ComponentProps, ReactNode } from "react";
import { Choices as NewChoices } from "@/app/portal/attendance/_components/kit";
import LookButton from "@/app/portal/calendar/LookButton";
import type { EvtContext } from "@/lib/events";
import { EVT_LOOK_COOKIE, asEvtLook } from "@/lib/events-look";
import { EvtNav, eventLinks } from "./nav";
import { EvtShell, type EvtTab } from "./shell";
import { Choices as OldChoices, PageHead, muted } from "./ui";

export const getEvtLook = async () => asEvtLook((await cookies()).get(EVT_LOOK_COOKIE)?.value);

export default async function EvtPage({ active, ctx, over = "EVT · Team Events", width = "max-w-[1200px]", body, inner, crumb, title, sub, actions, children }: {
  /** The tab that's picked. A page inside a tab (an event, a form) names the tab it belongs to. */
  active: EvtTab;
  ctx: EvtContext;
  /** Old look only: the small line above the title, and how wide the page is. */
  over?: string;
  width?: string;
  /** New look only: how wide the content gets, for forms. */
  body?: string;
  /** A page inside a tab: the old look has no tabs there. */
  inner?: boolean;
  /** Old look only: a link back, above the heading. The new look has its tabs there. */
  crumb?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  if ((await getEvtLook()) === "new") {
    return <EvtShell links={await eventLinks(ctx)} active={active} title={title} sub={sub} actions={actions} body={body}>{children}</EvtShell>;
  }
  return (
    <main className={`mx-auto px-4 py-8 sm:px-6 sm:py-10 ${width}`}>
      <div className={`relative z-10 flex justify-between gap-3 ${crumb ? "mb-3" : "-mb-5"}`}>
        <div>{crumb}</div>
        <LookButton look="classic" cookie={EVT_LOOK_COOKIE} className={`h-5 shrink-0 text-xs underline hover:text-[color:var(--p-accent)] ${muted}`} />
      </div>
      <PageHead eyebrowText={over} title={<span className="break-words">{title}</span>} actions={actions}>{sub}</PageHead>
      {!inner && <EvtNav active={active} links={await eventLinks(ctx)} />}
      {children}
    </main>
  );
}

/** Links for picking a type, season or view, in either look. */
export async function Choices(p: ComponentProps<typeof NewChoices>) {
  return (await getEvtLook()) === "new" ? <NewChoices {...p} /> : <OldChoices {...p} />;
}
