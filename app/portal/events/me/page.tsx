import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getTypes, peopleNames, requireEvt } from "@/lib/events-server";
import { loadImpact, seasonRange } from "@/lib/events-impact";
import { EVENT_COLS, HOUR_TYPES, SIGNUP_COLS, hoursLabel, nowMs, type EvtEvent, type Signup } from "@/lib/events";
import { answerParentOk } from "../actions";
import { Act } from "../_components/Act";
import { AlertsForm } from "../_components/AlertsForm";
import { EvtNav } from "../_components/nav";
import { EventRow, PageHead, Stat, btnSmall, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "My events · Team Events" };

export default async function MyEvents() {
  const ctx = await requireEvt("/portal/events/me");
  const sb = await createClient();
  const ids = [ctx.me.id, ...ctx.students.map((s) => s.id)];
  const nowIso = new Date(nowMs()).toISOString();
  const season = seasonRange();
  const [types, { data: su }, { data: ch }, { data: org }, { data: prefs }, impact] = await Promise.all([
    getTypes(sb),
    sb.from("evt_signups").select(SIGNUP_COLS).in("member_id", ids).neq("status", "dropped"),
    sb.from("evt_checkins").select("event_id").eq("member_id", ctx.me.id),
    sb.from("evt_organizers").select("event_id").eq("member_id", ctx.me.id),
    sb.from("notification_prefs").select("evt_email, evt_push").eq("user_id", ctx.me.id).maybeSingle(),
    loadImpact(season.from, season.to).catch(() => ({ events: [], members: [] })),
  ]);
  const signups = (su ?? []) as Signup[];
  const checkedIds = (ch ?? []).map((c) => c.event_id as string);
  const orgIds = (org ?? []).map((o) => o.event_id as string);
  const evIds = Array.from(new Set([...signups.map((s) => s.event_id), ...checkedIds, ...orgIds]));
  const { data: evs } = evIds.length ? await sb.from("evt_events").select(EVENT_COLS).in("id", evIds) : { data: [] };
  const events = ((evs ?? []) as unknown as EvtEvent[]).sort((a, z) => a.starts_at.localeCompare(z.starts_at));
  const { data: refl } = checkedIds.length ? await sb.from("evt_reflections").select("event_id").eq("member_id", ctx.me.id).in("event_id", checkedIds) : { data: [] };
  const wrote = new Set((refl ?? []).map((r) => r.event_id as string));
  const names = await peopleNames(sb, ids);
  const typeOf = (k: string) => types.find((t) => t.key === k);

  const upcoming = events.filter((e) => e.ends_at >= nowIso && ["open", "closed", "draft"].includes(e.status) && signups.some((s) => s.event_id === e.id));
  const okPending = signups.filter((s) => s.parent_ok === "pending" && ctx.students.some((x) => x.id === s.member_id));
  const reflDue = events.filter((e) => e.reflection_required && checkedIds.includes(e.id) && !wrote.has(e.id) && e.status !== "cancelled");
  const wrapDue = events.filter((e) => orgIds.includes(e.id) && ["open", "closed"].includes(e.status) && e.ends_at < nowIso);
  const organizing = events.filter((e) => orgIds.includes(e.id) && ["draft", "open", "closed"].includes(e.status) && e.ends_at >= nowIso);
  const evName = (id: string) => events.find((e) => e.id === id)?.title ?? "an event";
  const mine = impact.members.filter((m) => ids.includes(m.member_id));

  const who = (e: EvtEvent) => {
    const rows = signups.filter((s) => s.event_id === e.id);
    return <span className={muted}>{rows.map((s) => `${s.member_id === ctx.me.id ? "You" : names[s.member_id]}${s.status === "waitlist" ? ` (waitlist #${s.wait_pos})` : ""}${s.parent_ok === "pending" ? " · parent OK pending" : ""}`).join(" · ")}</span>;
  };

  return (
    <main className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Team Events" title={ctx.can("use") ? "My events" : "My students"}>
        What you&apos;re signed up for, what&apos;s waiting on you, and your hours this season.
      </PageHead>
      <EvtNav active="mine" ctx={ctx} />

      {okPending.length > 0 && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Parent OK needed</h2>
          <ul className="mt-3 space-y-2">
            {okPending.map((s) => (
              <li key={s.id} className={`${panel} flex flex-wrap items-center gap-3`}>
                <span className="min-w-0 flex-1"><b>{names[s.member_id]}</b> signed up for <Link className="underline" href={`/portal/events/${s.event_id}`}>{evName(s.event_id)}</Link></span>
                <Act className={btnSmall} action={answerParentOk.bind(null, s.id, true)}>OK ✓</Act>
                <Act className={btnSmall} action={answerParentOk.bind(null, s.id, false)}>Not this time</Act>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(reflDue.length > 0 || wrapDue.length > 0) && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Waiting on you</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {wrapDue.map((e) => <li key={`w${e.id}`} className={panel}>Wrap up <Link className="font-semibold underline" href={`/portal/events/${e.id}/wrapup`}>{e.title}</Link> and mark its crew list Done so the hours count.</li>)}
            {reflDue.map((e) => <li key={`r${e.id}`} className={panel}>Write your reflection for <Link className="font-semibold underline" href={`/portal/events/${e.id}#reflection`}>{e.title}</Link>.</li>)}
          </ul>
        </section>
      )}

      <section className="mt-6">
        <h2 className={sectionTitle}>Coming up</h2>
        {upcoming.length ? (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">{upcoming.map((e) => <EventRow key={e.id} ev={e} type={typeOf(e.type_key)} note={who(e)} />)}</div>
        ) : <p className={`mt-2 text-sm ${muted}`}>Nothing yet. <Link className="underline" href="/portal/events">See what&apos;s coming up</Link>.</p>}
      </section>

      {organizing.length > 0 && (
        <section className="mt-6">
          <h2 className={sectionTitle}>You&apos;re organizing</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">{organizing.map((e) => <EventRow key={e.id} ev={e} type={typeOf(e.type_key)} />)}</div>
        </section>
      )}

      <section className="mt-8">
        <h2 className={sectionTitle}>Hours this season ({season.label})</h2>
        {mine.length ? mine.map((m) => (
          <div key={m.member_id} className="mt-3">
            {ctx.students.length > 0 && <p className="font-semibold">{m.member_id === ctx.me.id ? "You" : m.name}</p>}
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Events" value={m.events} />
              {HOUR_TYPES.map((h) => <Stat key={h.key} label={h.label} value={hoursLabel(m[h.key])} />)}
            </div>
          </div>
        )) : <p className={`mt-2 text-sm ${muted}`}>No event hours yet. They show up here (and in Attendance / Hours) once an organizer marks the crew list Done.</p>}
      </section>

      <section className={`${panel} mt-8 max-w-xl`}>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">My Team Events alerts</h2>
        <p className={`mb-3 text-sm ${muted}`}>Reminders the day before and 2 hours before, waitlist spots, changes, cancellations and parent OKs.</p>
        <AlertsForm email={prefs?.evt_email ?? true} push={prefs?.evt_push ?? true} />
      </section>
    </main>
  );
}
