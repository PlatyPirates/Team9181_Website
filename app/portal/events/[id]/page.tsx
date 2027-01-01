import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, getEvtSettings, loadEvent, noMediaConsent, requireEvt } from "@/lib/events-server";
import { AFTER_TEMPLATES, PREP_TEMPLATES } from "@/lib/events-prep";
import { driveStatus } from "@/lib/events-drive";
import { SCOPES, atLabel, nowMs, shiftFill, timeRange, whenLabel, type Signup } from "@/lib/events";
import {
  answerParentOk, dropSignup, finishEvent, reopenEvent, setEventStatus, setSignupStatus, setUpScouting,
} from "../actions";
import { Act } from "../_components/Act";
import { EventFolder } from "../_components/EventFolder";
import { EventChecklists } from "../_components/EventChecklists";
import { EventTasks } from "../_components/EventTasks";
import { ListsView } from "../_components/lists";
import DocsBox from "@/components/portal/DocsBox";
import { MatchDay } from "@/components/scouting/MatchDay";
import { MediaGrid } from "../_components/MediaGrid";
import { PrepDocs } from "../_components/PrepDocs";
import { MediaUploader, PitchDecision, ReflectionForm, SignupBox, type SignupPerson } from "../_components/forms";
import EvtPage from "../_components/EvtPage";
import { Pill, StatusChip, TypeChip, btnCta, btnGhost, btnSmall, hintBox, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Team event" };

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireEvt(`/portal/events/${id}`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  const { event: ev, type, shifts, roles, signups, organizers, checkins, media, manages, names, lists, slots, claims, orders, docs, docPeople } = b;
  const sb = await createClient();
  const staff = manages || ctx.can("see_private");
  const isComp = type?.hour_type === "competition" && !["pitch", "declined", "cancelled"].includes(ev.status);
  const [settings, drive, { data: myRefl }, { data: refls }, { data: priv }, members, { data: scoutingData }] = await Promise.all([
    getEvtSettings(sb),
    driveStatus().catch(() => ({ ready: false, connected: false, email: null, error: null })),
    sb.from("evt_reflections").select("body, ok_to_quote").eq("event_id", id).eq("member_id", ctx.me.id).maybeSingle(),
    staff ? sb.from("evt_reflections").select("member_id, body, ok_to_quote").eq("event_id", id) : Promise.resolve({ data: [] }),
    staff ? sb.from("evt_private").select("highlights").eq("event_id", id).maybeSingle() : Promise.resolve({ data: null }),
    manages ? activeMembers(sb) : Promise.resolve([]),
    isComp ? sb.rpc("sct_portal_state", { p_portal: id }) : Promise.resolve({ data: null }),
  ]);
  const scouting = scoutingData as { manage: boolean; event: { id: string; name: string } | null } | null;
  const nobodyIn = !checkins.length && signups.some((s) => s.status === "going");
  const name = (uid: string | null | undefined) => (uid && names[uid]) || "Someone";
  const roleName = (rid: string | null) => roles.find((r) => r.id === rid)?.name;
  const now = nowMs();
  const started = Date.parse(ev.starts_at) <= now;
  const ended = Date.parse(ev.ends_at) <= now;
  const live = signups.filter((s) => s.status !== "dropped");
  const showNoShow = staff || settings.noshow_visibility === "everyone";
  const myIds = new Set([ctx.me.id, ...ctx.students.map((s) => s.id)]);
  const mine = live.filter((s) => myIds.has(s.member_id));
  const checkedIn = checkins.some((c) => c.member_id === ctx.me.id);

  // Who the viewer can sign up: themself (if they use the app) and their students.
  const isAdult = ctx.me.role !== "student";
  const signupOpen = ev.status === "open" && !ended && (!ev.closes_at || Date.parse(ev.closes_at) > now);
  const people: SignupPerson[] = [];
  if (ctx.can("use") && (ev.signup_scope !== "invite" || manages)) {
    people.push({ id: ctx.me.id, name: "Me", kind: isAdult ? "helper" : "member", taken: live.filter((s) => s.member_id === ctx.me.id).map((s) => s.shift_id) });
  }
  if (ev.signup_scope !== "invite") {
    for (const s of ctx.students) people.push({ id: s.id, name: s.name, kind: "member", taken: live.filter((x) => x.member_id === s.id).map((x) => x.shift_id) });
  }

  // Adult ratio and media consent (organizers and staff).
  const going = live.filter((s) => s.status === "going");
  const students = new Set(going.filter((s) => s.kind === "member").map((s) => s.member_id)).size;
  const adults = new Set(going.filter((s) => s.kind === "helper").map((s) => s.member_id)).size;
  const ratioShort = ev.students_per_adult != null && students > 0 && adults * ev.students_per_adult < students;
  const noConsent = staff ? await noMediaConsent(Array.from(new Set(going.map((s) => s.member_id)))) : new Set<string>();

  const crewRow = (s: Signup) => (
    <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
      <span className="font-semibold">{name(s.member_id)}</span>
      {s.kind === "helper" && <Pill tone="info">Adult helper</Pill>}
      {roleName(s.role_id) && <span className={`text-sm ${muted}`}>· {roleName(s.role_id)}</span>}
      {s.parent_ok === "pending" && <Pill tone="warn">Waiting on parent OK</Pill>}
      {s.parent_ok === "declined" && <Pill tone="bad">Parent said no</Pill>}
      {s.status === "waitlist" && <Pill tone="warn">Waitlist #{s.wait_pos}</Pill>}
      {showNoShow && s.no_show && <Pill tone="bad">No-show</Pill>}
      {staff && noConsent.has(s.member_id) && <span title="No media consent in Profile: keep them out of photos we share">📷✕</span>}
      {checkins.some((c) => c.member_id === s.member_id) && <Pill tone="ok">Checked in</Pill>}
      <span className="ml-auto flex flex-wrap gap-2">
        {manages && s.status === "waitlist" && <Act className={btnSmall} action={setSignupStatus.bind(null, s.id, "going")}>Move in</Act>}
        {(manages || myIds.has(s.member_id)) && ev.status !== "done" && (
          <Act className={btnSmall} action={dropSignup.bind(null, s.id)} confirm={`Drop ${name(s.member_id)} from this event?`}>Drop</Act>
        )}
        {ctx.students.some((x) => x.id === s.member_id) && s.parent_ok === "pending" && (
          <>
            <Act className={btnSmall} action={answerParentOk.bind(null, s.id, true)}>Parent OK ✓</Act>
            <Act className={btnSmall} action={answerParentOk.bind(null, s.id, false)}>Not this time</Act>
          </>
        )}
      </span>
    </li>
  );

  return (
    <EvtPage active={ev.status === "pitch" || ev.status === "declined" ? "pitches" : "home"} ctx={ctx} inner
      crumb={<Link href="/portal/events" className="text-sm font-semibold text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]">← All team events</Link>}
      title={ev.title}
      actions={manages ? <>
        {ev.status !== "pitch" && ev.status !== "declined" && <Link href={`/portal/events/${id}/edit`} className={btnGhost}>Edit</Link>}
        {["open", "closed", "done"].includes(ev.status) && <Link href={`/portal/events/${id}/checkin`} className={btnGhost}>Check-in</Link>}
        {["open", "closed", "done"].includes(ev.status) && started && <Link href={`/portal/events/${id}/wrapup`} className={btnCta}>Wrap-up</Link>}
      </> : undefined}
      sub={<span className="flex flex-wrap items-center gap-2">
        {/* Cream behind the see-through chips, so they read on Heritage's maroon page. */}
        {[<TypeChip key="t" type={type} />, <StatusChip key="s" status={ev.status} />].map((c) => <span key={c.key} className="inline-flex rounded-full in-data-[portal-theme=heritage]:bg-[#f7ecd2]">{c}</span>)}
        <span>{whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}{ev.location ? ` · ${ev.location}` : ""}</span>
      </span>}>
      {ev.status === "pitch" && (
        <section className={`${hintBox} mt-5 space-y-3`}>
          <p><b>Pitched by {name(ev.pitched_by)}.</b> {ev.pitch_note}</p>
          {ctx.can("approve_pitches") ? <PitchDecision id={id} /> : <p className={muted}>A mentor or Lead will approve it. Then it goes on the Calendar as a Draft.</p>}
        </section>
      )}
      {ev.status === "declined" && <p className={`${hintBox} mt-5`}>This pitch was declined{ev.decided_by ? ` by ${name(ev.decided_by)}` : ""}.{ev.decision_note ? ` “${ev.decision_note}”` : ""}</p>}
      {ev.status === "cancelled" && <p className={`${hintBox} mt-5`}>This event was cancelled.</p>}
      {ev.status === "draft" && manages && <p className={`${hintBox} mt-5`}>This is a Draft: only organizers see it. Set up shifts and roles with Edit, then publish it by opening sign-ups.</p>}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {isComp && <MatchDay portal={id} />}
          {ev.summary && <section className={panel}><p className="whitespace-pre-line">{ev.summary}</p></section>}

          <section>
            <h2 className={sectionTitle}>Crew list</h2>
            <p className={`text-sm ${muted}`}>
              {SCOPES.find((s) => s.key === ev.signup_scope)?.label}{ev.scope_subteam ? `: ${ev.scope_subteam}` : ""}
              {ev.needs_parent_ok ? " · needs a parent's OK" : ""}
              {ev.closes_at ? ` · sign-ups close ${atLabel(ev.closes_at)}` : ""}
            </p>
            {ratioShort && <p className={`${hintBox} mt-3`}>⚠ {students} students and {adults} adult helper{adults === 1 ? "" : "s"}: this event wants 1 adult per {ev.students_per_adult} students.</p>}
            <div className="mt-3 space-y-4">
              {shifts.map((sh) => {
                const f = shiftFill(sh, signups);
                const rows = live.filter((s) => s.shift_id === sh.id).sort((a, z) => (a.status === z.status ? 0 : a.status === "going" ? -1 : 1) || (a.wait_pos ?? 0) - (z.wait_pos ?? 0));
                return (
                  <div key={sh.id} className={panel}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-[color:var(--p-text)]">{sh.label} <span className={`text-sm font-normal ${muted}`}>{timeRange(sh.starts_at, sh.ends_at)}</span></h3>
                      <span className={`text-sm ${muted}`}>
                        {f.crew}{sh.capacity != null ? ` of ${sh.capacity}` : ""} going{f.helpers ? ` · ${f.helpers} adult${f.helpers === 1 ? "" : "s"}` : ""}{f.waiting ? ` · ${f.waiting} waiting` : ""}
                        {f.short && <b className="ml-1 text-[color:var(--p-error-text)]">· needs {sh.min_needed! - f.crew} more</b>}
                      </span>
                    </div>
                    {rows.length ? <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">{rows.map(crewRow)}</ul>
                      : <p className={`mt-2 text-sm ${muted}`}>Nobody yet.</p>}
                  </div>
                );
              })}
            </div>
            {roles.length > 0 && (
              <p className={`mt-2 text-sm ${muted}`}>Roles: {roles.map((r) => `${r.name}${r.capacity ? ` (${r.capacity})` : ""}`).join(", ")}</p>
            )}
          </section>

          {lists.length > 0 && (
            <section id="lists" className="scroll-mt-20">
              <h2 className={sectionTitle}>Sign-up lists</h2>
              <div className="mt-3">
                <ListsView eventId={id} meId={ctx.me.id} manages={manages} now={now}
                  canClaim={ctx.can("use") && !["done", "cancelled", "declined", "pitch"].includes(ev.status)}
                  lists={lists} slots={slots} claims={claims} orders={orders} names={names} />
              </div>
            </section>
          )}

          {!["pitch", "declined"].includes(ev.status) && <EventChecklists eventId={id} closed={ev.status === "cancelled"} />}

          {!["pitch", "declined"].includes(ev.status) && <EventTasks eventId={id} me={ctx.me.id} closed={ended || ev.status === "done" || ev.status === "cancelled"} />}

          {!["pitch", "declined"].includes(ev.status) && (
            <PrepDocs eventId={id} docs={docs} docPeople={docPeople} manages={manages} driveReady={drive.connected} members={members}
              templates={PREP_TEMPLATES.map(({ key, label, kind, about }) => ({ key, label, kind, about }))} />
          )}

          <section>
            <h2 className={sectionTitle}>Photos and videos</h2>
            {(manages || mine.some((s) => s.status === "going") || checkedIn) && ev.status !== "cancelled" && (
              <div className={`${panel} mt-3`}>
                <MediaUploader eventId={id} ready={drive.connected} canConnect={ctx.can("settings")} />
                {drive.connected && <EventFolder eventId={id} id={ev.drive_folder_id} path={ev.drive_folder_path} picked={ev.drive_folder_picked} manages={manages} />}
              </div>
            )}
            <MediaGrid media={media} names={names} ctx={ctx} manages={manages} noConsent={noConsent} />
          </section>

          {started && !["pitch", "declined", "cancelled"].includes(ev.status) && (
            <PrepDocs stage="after" eventId={id} docs={docs} docPeople={docPeople} manages={manages} driveReady={drive.connected} members={members}
              templates={AFTER_TEMPLATES.map(({ key, label, kind, about }) => ({ key, label, kind, about }))} />
          )}

          <DocsBox app="event" id={id} box={panel} head="font-display text-lg font-bold text-[color:var(--p-text)]" />

          {(ev.media_links ?? []).length > 0 && (
            <section className={panel}>
              <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Links</h2>
              <ul className="mt-1 space-y-1 text-sm">
                {ev.media_links.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer" className="break-all underline">{u}</a></li>)}
              </ul>
            </section>
          )}

          {staff && (refls ?? []).length > 0 && (
            <section>
              <h2 className={sectionTitle}>Reflections</h2>
              <ul className="mt-3 space-y-3">
                {(refls ?? []).map((r) => (
                  <li key={r.member_id as string} className={panel}>
                    <p className="whitespace-pre-line text-sm">{r.body as string}</p>
                    <p className={`mt-1 text-xs ${muted}`}>{name(r.member_id as string)}{r.ok_to_quote ? " · OK to quote" : ""}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {staff && priv?.highlights && (
            <section className={panel}>
              <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Highlights and notes (team only)</h2>
              <p className="mt-1 whitespace-pre-line text-sm">{priv.highlights as string}</p>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-4">
          {signupOpen && people.length > 0 && (
            <section className={panel}>
              <h2 className="mb-3 font-display text-lg font-bold text-[color:var(--p-text)]">Sign up</h2>
              <SignupBox eventId={id}
                shifts={shifts.map((s) => { const f = shiftFill(s, signups); return { id: s.id, label: s.label, time: timeRange(s.starts_at, s.ends_at), full: f.left === 0, left: f.left }; })}
                roles={roles.map((r) => ({ id: r.id, name: r.name, note: r.badge_id ? "needs a Training badge" : undefined }))}
                people={people} />
            </section>
          )}
          {!signupOpen && ev.status === "open" && <p className={`${hintBox}`}>Sign-ups are closed.</p>}
          {ev.signup_scope === "invite" && !manages && ev.status === "open" && <p className={hintBox}>Invite only: ask an organizer to add you.</p>}

          {mine.length > 0 && (
            <section className={panel}>
              <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">{ctx.students.length ? "Your crew" : "You're signed up"}</h2>
              <ul className="mt-1 text-sm">
                {mine.map((s) => (
                  <li key={s.id}>{s.member_id === ctx.me.id ? "You" : name(s.member_id)}: {shifts.find((x) => x.id === s.shift_id)?.label}
                    {s.status === "waitlist" ? ` (waitlist #${s.wait_pos})` : ""}{s.parent_ok === "pending" ? " · waiting on a parent OK" : ""}</li>
                ))}
              </ul>
            </section>
          )}

          {(checkedIn || (mine.some((s) => s.member_id === ctx.me.id && s.status === "going") && ended)) && ev.status !== "cancelled" && (
            <section id="reflection" className={panel}>
              <h2 className="mb-2 font-display text-lg font-bold text-[color:var(--p-text)]">Your reflection{ev.reflection_required ? "" : " (optional)"}</h2>
              {checkedIn ? <ReflectionForm id={id} body={(myRefl?.body as string) ?? ""} okToQuote={!!myRefl?.ok_to_quote} />
                : <p className={`text-sm ${muted}`}>Reflections open once an organizer checks you in.</p>}
            </section>
          )}

          <section className={panel}>
            <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Organizers</h2>
            <p className="text-sm">{organizers.map(name).join(", ") || "None yet"}</p>
            {ev.calendar_event_id && <p className={`mt-2 text-sm`}><Link className="underline" href={`/portal/calendar?event=${ev.calendar_event_id}${ev.occurrence ? `&occ=${encodeURIComponent(ev.occurrence)}` : ""}`}>See it on the team Calendar</Link></p>}
          </section>

          {scouting && (scouting.event || scouting.manage) && (
            <section className={`${panel} space-y-2`}>
              <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Matches and scouting</h2>
              {scouting.event ? (
                <Link href={scouting.manage ? `/portal/scouting/event?open=${scouting.event.id}` : "/portal/scouting"} className="font-semibold underline">Open {scouting.event.name} in Competition</Link>
              ) : (
                <>
                  <p className={`text-sm ${muted}`}>The Competition app doesn&apos;t have this one yet.</p>
                  <Act className={btnGhost} action={setUpScouting.bind(null, id)}>Set it up in Competition</Act>
                </>
              )}
            </section>
          )}

          {manages && (
            <section className={`${panel} space-y-2`}>
              <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Organizer tools</h2>
              <div className="flex flex-wrap gap-2">
                {ev.status === "draft" && <Act className={btnCta} action={setEventStatus.bind(null, id, "open")}>Open sign-ups</Act>}
                {ev.status === "open" && <Act className={btnGhost} action={setEventStatus.bind(null, id, "closed")}>Close sign-ups</Act>}
                {ev.status === "closed" && <Act className={btnGhost} action={setEventStatus.bind(null, id, "open")}>Reopen sign-ups</Act>}
                {["open", "closed"].includes(ev.status) && started && (
                  <Act className={btnCta} action={finishEvent.bind(null, id)} confirm="Mark the crew list Done? Everyone checked in gets their hours in Attendance / Hours, and anyone signed up who wasn't checked in is marked a no-show.">
                    Crew list Done
                  </Act>
                )}
                {ev.status === "done" && ctx.can("edit_any") && <Act className={btnGhost} action={reopenEvent.bind(null, id)} confirm="Reopen? Its hours come out of Attendance until it's Done again.">Reopen</Act>}
                {["draft", "open", "closed"].includes(ev.status) && (
                  <Act className={btnSmall} action={setEventStatus.bind(null, id, "cancelled")} confirm="Cancel this event? Everyone signed up (and their parents) will be told.">Cancel event</Act>
                )}
              </div>
              {ended && nobodyIn && ["open", "closed"].includes(ev.status) && (
                <p className="text-sm">Nobody checked in. {ctx.can("edit_any") ? <Link className="underline" href={`/portal/events/${id}/wrapup#hours`}>Enter their hours</Link> : "Ask a Lead to enter hours on the Wrap-up page"} before you mark it Done, or everyone is marked a no-show.</p>
              )}
              {lists.length === 0 && ["draft", "open", "closed"].includes(ev.status) && (
                <p className="text-sm"><Link className="underline" href={`/portal/events/${id}/edit#lists`}>+ Add a sign-up list</Link> <span className={muted}>(food, games, food orders)</span></p>
              )}
              {ev.status === "done" && <p className={`text-sm ${muted}`}>Done{ev.done_at ? ` ${atLabel(ev.done_at)}` : ""}. {ctx.can("edit_any") && <Link className="underline" href={`/portal/events/${id}/wrapup#hours`}>See or change hours</Link>}</p>}
            </section>
          )}
        </aside>
      </div>
    </EvtPage>
  );
}
