import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getTypes, requireEvt } from "@/lib/events-server";
import { whenLabel } from "@/lib/events";
import { LinkForm } from "../_components/LinkForm";
import EvtPage from "../_components/EvtPage";
import { muted, panel } from "../_components/ui";

export const metadata: Metadata = { title: "Make it a team event · Team Events" };

// From a Calendar event: go to its team event, or (with Create) make it one.
export default async function LinkPage({ searchParams }: { searchParams: Promise<{ event?: string; occ?: string }> }) {
  const q = await searchParams;
  const ctx = await requireEvt("/portal/events/link");
  const calId = /^[0-9a-f-]{36}$/i.test(q.event ?? "") ? q.event! : null;
  if (!calId) redirect("/portal/events");
  const sb = await createClient();
  const { data: cal } = await sb.from("calendar_events").select("id, title, starts_at, ends_at, all_day, rrule").eq("id", calId).maybeSingle();
  if (!cal) redirect("/portal/events");
  const occ = cal.rrule && q.occ && !Number.isNaN(Date.parse(q.occ)) ? new Date(q.occ).toISOString() : "";
  const { data: ev } = await sb.from("evt_events").select("id").eq("calendar_event_id", calId).eq("occurrence", occ)
    .not("status", "in", "(declined,cancelled)").maybeSingle();
  if (ev) redirect(`/portal/events/${ev.id}`);
  const types = ctx.can("create") ? await getTypes(sb) : [];
  const start = occ || (cal.starts_at as string);
  const end = occ ? new Date(Date.parse(occ) + Date.parse(cal.ends_at as string) - Date.parse(cal.starts_at as string)).toISOString() : (cal.ends_at as string);
  return (
    <EvtPage active="home" ctx={ctx} inner width="max-w-[700px]" body="max-w-[700px]" title={cal.title as string}
      sub={<>{whenLabel(start, end, !!cal.all_day)}</>}>
      <div className={`${panel} mt-6`}>
        {ctx.can("create") ? (
          <>
            <p className="mb-3">This Calendar event isn&apos;t in Team Events yet. Add it to take sign-ups, check people in and count their hours. It starts as a Draft.</p>
            <LinkForm calId={calId} occ={occ} types={types} />
          </>
        ) : (
          <p className={muted}>This Calendar event isn&apos;t in Team Events. <Link className="underline" href="/portal/events">See team events</Link>.</p>
        )}
      </div>
    </EvtPage>
  );
}
