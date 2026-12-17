import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadEvent, requireEvt } from "@/lib/events-server";
import { hoursLabel, whenLabel } from "@/lib/events";
import { WrapupForm } from "../../_components/forms";
import { PageHead, Stat, btnGhost, hintBox } from "../../_components/ui";

export const metadata: Metadata = { title: "Wrap-up · Team Events" };

export default async function WrapupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireEvt(`/portal/events/${id}/wrapup`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  if (!b.manages) redirect(`/portal/events/${id}`);
  const sb = await createClient();
  const { data: priv } = await sb.from("evt_private").select("highlights").eq("event_id", id).maybeSingle();
  const ev = b.event;
  const hrs = b.checkins.reduce((a, c) => {
    const end = c.out_at ? Date.parse(c.out_at) : Math.min(Date.parse(ev.ends_at), Date.parse(c.in_at) + 16 * 3600_000);
    return a + Math.max(0, end - Date.parse(c.in_at)) / 3600_000 + Number(ev.travel_hours || 0);
  }, 0);
  return (
    <main className="mx-auto max-w-[900px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Wrap-up" title={ev.title} actions={<Link href={`/portal/events/${id}`} className={btnGhost}>Back to the event</Link>}>
        {whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}. This goes into the Impact log for award write-ups and grant reports.
      </PageHead>
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Checked in" value={b.checkins.length} />
        <Stat label="Crew hours (about)" value={hoursLabel(hrs)} sub={ev.status === "done" ? "in Attendance / Hours" : "counted when Done"} />
        <Stat label="Photos and videos" value={b.media.length} />
      </div>
      {ev.status !== "done" && <p className={`${hintBox} mt-4`}>When everyone&apos;s checked in and out, mark the crew list Done on the event page so the hours count.</p>}
      <div className="mt-6 portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4">
        <WrapupForm id={id} reached={ev.reached} estimate={ev.reached_estimate} audience={ev.audience ?? []} outcome={ev.outcome ?? ""}
          partners={ev.partners ?? ""} links={ev.media_links ?? []} highlights={(priv?.highlights as string) ?? ""} showHighlights />
      </div>
    </main>
  );
}
