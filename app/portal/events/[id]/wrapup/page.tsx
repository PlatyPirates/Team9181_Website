import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, loadEvent, noMediaConsent, peopleNames, requireEvt } from "@/lib/events-server";
import { AFTER_TEMPLATES } from "@/lib/events-prep";
import { driveStatus } from "@/lib/events-drive";
import { HOURS_AS, atLabel, hoursLabel, nowMs, whenLabel, type HoursAs } from "@/lib/events";
import { finishEvent } from "../../actions";
import { Act } from "../../_components/Act";
import { EventFolder } from "../../_components/EventFolder";
import { LeadHours, type HoursPerson } from "../../_components/LeadHours";
import { MediaGrid } from "../../_components/MediaGrid";
import { PrepDocs } from "../../_components/PrepDocs";
import { MediaUploader, WrapupForm } from "../../_components/forms";
import EvtPage from "../../_components/EvtPage";
import { Stat, btnCta, btnGhost, hintBox, muted, panel } from "../../_components/ui";

export const metadata: Metadata = { title: "Wrap-up · Team Events" };

const heading = "font-display text-lg font-bold text-[color:var(--p-text)]";
const HOUR = 3600_000;
const round2 = (h: number) => String(Math.round(h * 100) / 100);

export default async function WrapupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireEvt(`/portal/events/${id}/wrapup`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  if (!b.manages) redirect(`/portal/events/${id}`);
  const { event: ev, type, shifts, signups, checkins, media, names, docs, docPeople } = b;
  const sb = await createClient();
  const isLead = ctx.can("edit_any");
  const going = signups.filter((s) => s.status === "going");
  const [{ data: priv }, { data: as }, { data: log }, drive, members, noConsent] = await Promise.all([
    sb.from("evt_private").select("highlights").eq("event_id", id).maybeSingle(),
    sb.from("evt_events").select("hours_as").eq("id", id).maybeSingle(),
    sb.from("evt_hours_log").select("member_id, new_in, new_out, actor_id, reason, at").eq("event_id", id).order("at", { ascending: false }).order("id").limit(500),
    driveStatus().catch(() => ({ ready: false, connected: false, email: null, error: null })),
    activeMembers(sb),
    noMediaConsent(Array.from(new Set([...going, ...checkins].map((s) => s.member_id)))),
  ]);
  const logNames = await peopleNames(sb, (log ?? []).flatMap((l) => [l.member_id as string | null, l.actor_id as string | null]));

  const done = ev.status === "done";
  const canClose = ["open", "closed", "done"].includes(ev.status) && Date.parse(ev.starts_at) <= nowMs();
  const hoursAs = ((as?.hours_as as HoursAs | null) ?? type?.hour_type ?? "") as HoursAs | "";
  const counted = hoursAs !== "" && hoursAs !== "none";
  const span = (mid: string) => {
    const mine = going.filter((s) => s.member_id === mid).map((s) => shifts.find((x) => x.id === s.shift_id)).filter((x) => x != null);
    return mine.length
      ? { start: Math.min(...mine.map((s) => Date.parse(s.starts_at))), end: Math.max(...mine.map((s) => Date.parse(s.ends_at))) }
      : { start: Date.parse(ev.starts_at), end: Date.parse(ev.ends_at) };
  };
  // Same rule as the database: no check-out means the end of their shift, 16 hours at most.
  const checkinHours = (c: (typeof checkins)[number]) => {
    const start = Date.parse(c.in_at);
    const end = c.out_at ? Date.parse(c.out_at) : span(c.member_id).end;
    return Math.max(0, c.source === "lead" ? end - start : Math.min(end - start, 16 * HOUR)) / HOUR;
  };
  const hrs = checkins.reduce((a, c) => a + checkinHours(c) + Number(ev.travel_hours || 0), 0);

  const ids = Array.from(new Set([...going, ...checkins].map((s) => s.member_id)));
  const crew: HoursPerson[] = ids.map((mid) => {
    const c = checkins.find((x) => x.member_id === mid);
    const s = span(mid);
    const adult = going.some((x) => x.member_id === mid && x.kind === "helper");
    const how = c ? (c.source === "lead" ? "Hours entered by a Lead" : c.out_at ? "Checked in and out" : "Checked in, never checked out") : "Never checked in";
    return { id: mid, name: names[mid] ?? "Someone", note: `${adult ? "Adult · " : ""}${how}`, here: !!c, hours: c ? round2(checkinHours(c)) : ev.all_day ? "" : round2((s.end - s.start) / HOUR) };
  }).sort((a, z) => a.name.localeCompare(z.name));

  // One line per save in the change log.
  const saves = new Map<string, { at: string; actor: string; reason: string; people: string[] }>();
  for (const l of log ?? []) {
    const k = `${l.at}|${l.actor_id}`;
    const g = saves.get(k) ?? { at: l.at as string, actor: logNames[l.actor_id as string] ?? "A Lead", reason: l.reason as string, people: [] };
    g.people.push(`${logNames[l.member_id as string] ?? "Someone"} ${l.new_in && l.new_out ? hoursLabel((Date.parse(l.new_out as string) - Date.parse(l.new_in as string)) / HOUR) : "taken off"}`);
    saves.set(k, g);
  }

  return (
    <EvtPage active="home" ctx={ctx} inner over="EVT · Wrap-up" width="max-w-[900px]" body="max-w-[1000px]" title={ev.title} actions={<Link href={`/portal/events/${id}`} className={btnGhost}>Back to the event</Link>}
      sub={<>{whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}. This goes into the Impact log for award write-ups and grant reports.</>}>
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="Checked in" value={checkins.length} />
        <Stat label="Crew hours (about)" value={hoursLabel(hrs)} sub={!counted ? "not counted in Attendance / Hours" : done ? "in Attendance / Hours" : "counted when Done"} />
        <Stat label="Photos and videos" value={media.length} />
      </div>

      <div className="mt-6 space-y-6">
        {canClose && (
          <section id="hours" className={`${panel} scroll-mt-20 space-y-3`}>
            <h2 className={heading}>Crew hours</h2>
            {done ? (
              <p className="text-sm">This event is Done.{" "}
                {counted ? <>Hours are in Attendance / Hours as <b>{HOURS_AS.find((h) => h.key === hoursAs)?.label.replace(/ \(.*/, "")}</b>.</> : "Its hours aren't counted in Attendance / Hours."}</p>
            ) : (
              <p className={`text-sm ${muted}`}>
                {!checkins.length ? "Nobody checked in at this event. " : `${checkins.length} ${checkins.length === 1 ? "person" : "people"} checked in. `}
                {isLead ? "Tick who was there, set their hours, and close it out." : !checkins.length ? "Check people in on the Check-in page, or ask a Lead to enter the hours here." : "Mark the crew list Done so the hours count."}
              </p>
            )}
            {!done && checkins.length > 0 && (
              <Act className={btnCta} action={finishEvent.bind(null, id)} confirm="Mark the crew list Done with the check-ins as they are? Anyone signed up who wasn't checked in is marked a no-show.">Crew list Done</Act>
            )}
            {isLead && (
              <LeadHours key={`${ev.status}-${ev.done_at ?? ""}`} eventId={id} crew={crew} others={members.filter((m) => !ids.includes(m.id)).map((m) => ({ id: m.id, name: m.name }))}
                defaultHours={ev.all_day ? "" : round2((Date.parse(ev.ends_at) - Date.parse(ev.starts_at)) / HOUR)}
                hoursAs={hoursAs} travel={Number(ev.travel_hours || 0)} done={done} startOpen={!done && !checkins.length} />
            )}
            {saves.size > 0 && (
              <details className="text-sm">
                <summary className={`cursor-pointer ${muted}`}>Hours entered by a Lead ({saves.size} {saves.size === 1 ? "change" : "changes"})</summary>
                <ul className="mt-2 space-y-2">
                  {[...saves.entries()].map(([k, s]) => (
                    <li key={k}><b>{s.actor}</b>, {atLabel(s.at)}: “{s.reason}”<div className={`text-xs ${muted}`}>{s.people.join(", ")}</div></li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}
        {!canClose && <p className={hintBox}>{ev.status === "cancelled" ? "This event was cancelled." : "Hours can be closed out once the event has started."}</p>}

        <section id="media" className={`${panel} scroll-mt-20`}>
          <h2 className={`${heading} mb-2`}>Photos and videos</h2>
          <MediaUploader eventId={id} ready={drive.connected} canConnect={ctx.can("settings")} />
          <MediaGrid media={media} names={names} ctx={ctx} manages noConsent={noConsent} />
          {drive.connected && <EventFolder eventId={id} id={ev.drive_folder_id} path={ev.drive_folder_path} picked={ev.drive_folder_picked} manages />}
        </section>

        <PrepDocs stage="after" eventId={id} docs={docs} docPeople={docPeople} manages driveReady={drive.connected} members={members}
          templates={AFTER_TEMPLATES.map(({ key, label, kind, about }) => ({ key, label, kind, about }))} />

        <section className={panel}>
          <h2 className={`${heading} mb-3`}>Impact</h2>
          <WrapupForm id={id} reached={ev.reached} estimate={ev.reached_estimate} audience={ev.audience ?? []} outcome={ev.outcome ?? ""}
            partners={ev.partners ?? ""} links={ev.media_links ?? []} highlights={(priv?.highlights as string) ?? ""} showHighlights />
        </section>
      </div>
    </EvtPage>
  );
}
