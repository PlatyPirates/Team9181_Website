// Every Calendar page: its tabs, heading and content, in the look picked on this device.
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { createClient } from "@/utils/supabase/server";
import { CAL_LOOK_COOKIE, asCalLook } from "@/lib/calendar/look";
import type { CalendarPermission } from "@/lib/calendar/types";
import CalendarNav, { calendarLinks, type CalendarTab } from "./CalendarNav";
import CalendarShell from "./CalendarShell";
import LookButton from "./LookButton";
import { eyebrow, h1, muted } from "./styles";

export const getCalLook = async () => asCalLook((await cookies()).get(CAL_LOOK_COOKIE)?.value);

export default async function CalendarPage({ active, perms, over, title, sub, actions, width = "max-w-[1200px] px-6", ownHead, children }: {
  active: CalendarTab;
  perms: CalendarPermission[];
  /** Old look only: the small line above the title, and how wide the page is. */
  over: string;
  width?: string;
  title: string;
  sub?: ReactNode;
  actions?: ReactNode;
  /** New look: the page draws its own heading. */
  ownHead?: boolean;
  children: ReactNode;
}) {
  const look = await getCalLook();
  let pending = 0;
  if (perms.includes("approve_requests")) {
    const sb = await createClient();
    const { count } = await sb.from("calendar_events").select("id", { count: "exact", head: true }).eq("status", "pending");
    pending = count ?? 0;
  }
  const links = calendarLinks(perms, pending);

  if (look === "new") {
    return <CalendarShell links={links} active={active} title={ownHead ? undefined : title} sub={sub} actions={actions}>{children}</CalendarShell>;
  }
  return (
    <main className={`mx-auto py-10 ${width}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className={eyebrow}>{over}</span>
        <LookButton look="classic" className={`text-xs underline hover:text-[color:var(--p-accent)] ${muted}`} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className={h1}>{title}</h1>{actions}</div>
      {sub && <div className={`mt-3 max-w-3xl [&>p]:mt-0 ${muted}`}>{sub}</div>}
      <CalendarNav items={links} active={active} />
      <div className="mt-6">{children}</div>
    </main>
  );
}
