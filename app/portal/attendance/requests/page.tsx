import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getSettings, peopleNames, requireAtt, signTrackPhotos } from "@/lib/attendance-server";
import { REVIEW_LABEL, SESSION_COLS, clock, dayLabel, duration, type FixRow, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { Empty, PageHead, Pill, btnCta, linkCls, muted, panel, sectionTitle } from "../_components/ui";
import { CancelFix, Decide, ReviewHours } from "./Decide";

export const metadata: Metadata = { title: "Requests · Attendance / Hours" };

const KIND: Record<string, string> = { in: "Earlier check-in", out: "Check-out time", edit: "Changed entry", missing: "Added time entry", delete: "Delete entry" };
const TONE = { pending: "warn", approved: "ok", declined: "bad", cancelled: "info" } as const;

function span(a: string | null, b: string | null, fmt: HoursFormat) {
  if (!a) return "–";
  return `${dayLabel(a)} · ${clock(a)} – ${b ? clock(b) : "open"}${b ? ` (${duration(Date.parse(b) - Date.parse(a), fmt)})` : ""}`;
}

export default async function RequestsPage() {
  const ctx = await requireAtt("/portal/attendance/requests", ["use", "approve", "approve_hours"]);
  const sb = await createClient();
  const canApprove = ctx.can("approve");
  const canHours = ctx.can("approve_hours");
  // Mentors and Leads approve each other's requests to delete a student's entry.
  const adult = ["mentor", "lead"].includes(ctx.me.role);
  const seeQueue = canApprove || adult;
  const fmt = (await getSettings(sb)).hours_format;
  const [{ data: queue }, { data: mine }, { data: hq }, { data: myTracked }] = await Promise.all([
    seeQueue ? sb.from("att_fix_requests").select("*").eq("status", "pending").order("created_at") : Promise.resolve({ data: [] }),
    sb.from("att_fix_requests").select("*").eq("member_id", ctx.me.id).order("created_at", { ascending: false }).limit(20),
    canHours ? sb.rpc("att_track_queue") : Promise.resolve({ data: [] }),
    sb.from("att_sessions").select(SESSION_COLS).eq("member_id", ctx.me.id).eq("kind", "tracked").not("ended_at", "is", null)
      .order("started_at", { ascending: false }).limit(15),
  ]);
  const hours = (hq ?? []) as { id: string; member_id: string; name: string; subteams: string[] | null; started_at: string; ended_at: string; online: boolean; note: string | null; photo_path: string | null;
    orig_started_at?: string | null; orig_ended_at?: string | null; ask_reason?: string | null; updated_at?: string }[];
  const photos = await signTrackPhotos(hours.map((h) => h.photo_path));
  const tracked = (myTracked ?? []) as SessionRow[];
  const q = ((queue ?? []) as FixRow[]).filter((f) =>
    f.member_id !== ctx.me.id && f.requested_by !== ctx.me.id && (f.kind === "delete" ? adult : canApprove));
  const my = ((mine ?? []) as FixRow[]).filter((f) => f.kind !== "delete" || !f.requested_by || f.requested_by === ctx.me.id);
  const { data: askedDel } = adult
    ? await sb.from("att_fix_requests").select("*").eq("kind", "delete").eq("requested_by", ctx.me.id).neq("member_id", ctx.me.id).order("created_at", { ascending: false }).limit(10)
    : { data: [] };
  const myDel = (askedDel ?? []) as FixRow[];
  const evIds = [...new Set([...q, ...my].map((f) => f.meeting_event_id).filter(Boolean))] as string[];
  const { data: mt } = evIds.length ? await sb.from("att_meetings").select("event_id, occ_start, title").in("event_id", evIds) : { data: [] };
  const meetingTitle = (f: FixRow) => f.meeting_event_id
    ? ((mt ?? []) as { event_id: string; occ_start: string; title: string }[]).find((m) => m.event_id === f.meeting_event_id && Date.parse(m.occ_start) === Date.parse(f.meeting_start ?? ""))?.title ?? "a meeting"
    : null;
  const sessIds = [...q, ...my, ...myDel].map((f) => f.session_id).filter(Boolean) as string[];
  const { data: sess } = sessIds.length ? await sb.from("att_sessions").select(SESSION_COLS).in("id", sessIds) : { data: [] };
  const byId = new Map(((sess ?? []) as SessionRow[]).map((s) => [s.id, s]));
  const names = await peopleNames(sb, [...q.flatMap((f) => [f.member_id, f.requested_by]), ...[...my, ...myDel].flatMap((f) => [f.decided_by, f.member_id])]);

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Requests" title={seeQueue || canHours ? "Requests" : "My requests"}>
        {seeQueue || canHours ? "Approve tracked hours, added time entries, time fixes and deletions. You can't approve your own." : "Your tracked hours, time entries and fixes, and what happened to them."}
      </PageHead>
      <AttNav active="requests" ctx={ctx} />
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/portal/attendance/fix?kind=missing" className={btnCta}>+ Add a time entry</Link>
      </div>

      {canHours && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Tracked hours to approve ({hours.length})</h2>
          {!hours.length ? <div className="mt-2"><Empty>Nothing waiting.</Empty></div> : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {hours.map((h) => (
                <article key={h.id} className={panel}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-semibold text-[color:var(--p-text)]">{h.name}</span>
                      <div className={`text-xs ${muted}`}>{h.subteams?.join(", ")}{h.online ? " · online" : ""}</div>
                    </div>
                    <Pill tone="info">{duration(Date.parse(h.ended_at) - Date.parse(h.started_at), fmt)}</Pill>
                  </div>
                  <div className="mt-2 text-sm text-[color:var(--p-text)]">{span(h.started_at, h.ended_at, fmt)}</div>
                  {h.orig_started_at && (
                    <div className="mt-1 text-sm text-[color:var(--p-text)]">
                      <Pill tone="warn">times changed</Pill> <span className={muted}>Tracked: {span(h.orig_started_at, h.orig_ended_at ?? null, fmt)}{h.ask_reason ? ` · “${h.ask_reason}”` : ""}</span>
                    </div>
                  )}
                  <p className="mt-2 whitespace-pre-line rounded bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]">{h.note}</p>
                  {h.photo_path && photos[h.photo_path] && (
                    <a href={photos[h.photo_path]} target="_blank" rel="noreferrer" className="mt-2 block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photos[h.photo_path]} alt={`Photo from ${h.name}`} className="max-h-56 rounded-lg border border-[color:var(--p-border)] object-cover" />
                    </a>
                  )}
                  <div className="mt-3"><ReviewHours key={h.updated_at} id={h.id} seen={h.updated_at} /></div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {seeQueue && (
        <section className="mt-6">
          <h2 className={sectionTitle}>{canApprove ? "Time entries and fixes to approve" : "Deletions to approve"} ({q.length})</h2>
          {!q.length ? <div className="mt-2"><Empty>Nothing waiting. Nice.</Empty></div> : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {q.map((f) => {
                const s = f.session_id ? byId.get(f.session_id) : null;
                return (
                  <article key={f.id} className={panel}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/portal/attendance/people/${f.member_id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{names[f.member_id] ?? "Someone"}</Link>
                        <div className={`text-xs ${muted}`}>{KIND[f.kind]} · asked {dayLabel(f.created_at)}{f.requested_by && f.requested_by !== f.member_id ? ` by ${names[f.requested_by] ?? "someone"}` : ""}</div>
                      </div>
                      {f.kind === "delete" ? <Pill tone="bad">delete</Pill> : s?.auto_closed && <Pill tone="warn">auto-closed</Pill>}
                    </div>
                    <dl className="mt-2 grid grid-cols-[70px_1fr] gap-y-1 text-sm">
                      {s && <><dt className={muted}>{f.kind === "delete" ? "Entry" : "Now"}</dt><dd className={f.kind === "delete" ? "font-semibold text-[color:var(--p-text)]" : "text-[color:var(--p-text)]"}>{span(s.started_at, s.ended_at, fmt)}</dd></>}
                      {f.kind !== "delete" && <><dt className={muted}>Asked</dt><dd className="font-semibold text-[color:var(--p-text)]">{span(f.want_started_at, f.want_ended_at, fmt)}</dd></>}
                      {meetingTitle(f) && <><dt className={muted}>Meeting</dt><dd className="text-[color:var(--p-text)]">{meetingTitle(f)}</dd></>}
                      {f.description && <><dt className={muted}>Did</dt><dd className="whitespace-pre-line text-[color:var(--p-text)]">{f.description}</dd></>}
                      <dt className={muted}>Why</dt><dd className="text-[color:var(--p-text)]">{f.reason}</dd>
                    </dl>
                    <div className="mt-3"><Decide key={f.updated_at} id={f.id} seen={f.updated_at} start={f.want_started_at} end={f.want_ended_at} times={f.kind !== "delete"} /></div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {ctx.can("use") && tracked.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>My tracked hours</h2>
          <ul className="mt-3 space-y-2">
            {tracked.map((s) => (
              <li key={s.id} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[color:var(--p-text)]">{span(s.started_at, s.ended_at, fmt)}</div>
                  <div className={`text-xs ${muted}`}>{s.note ? `“${s.note}”` : "No write-up yet"}{s.review_note ? ` · ${s.review_note}` : ""}</div>
                </div>
                <div className="flex items-center gap-3">
                  <Pill tone={s.review === "approved" ? "ok" : s.review === "declined" ? "bad" : "warn"}>{REVIEW_LABEL[s.review ?? ""] ?? s.review}</Pill>
                  <Link href={`/portal/attendance/fix?session=${s.id}`} className={`text-xs ${linkCls}`}>Edit</Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ctx.can("use") && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h2 className={sectionTitle}>My time entries and fixes</h2>
            <Link href="/portal/attendance/fix" className={`text-sm ${linkCls}`}>Change an entry →</Link>
          </div>
          {!my.length ? <div className="mt-2"><Empty>You haven&apos;t asked for any fixes.</Empty></div> : (
            <ul className="mt-3 space-y-2">
              {my.map((f) => (
                <li key={f.id} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-semibold text-[color:var(--p-text)]">{KIND[f.kind]}: {f.kind === "delete" ? span(byId.get(f.session_id ?? "")?.started_at ?? null, byId.get(f.session_id ?? "")?.ended_at ?? null, fmt) : span(f.want_started_at, f.want_ended_at, fmt)}{meetingTitle(f) ? ` · ${meetingTitle(f)}` : ""}</div>
                    <div className={`text-xs ${muted}`}>
                      {f.updated_at && Date.parse(f.updated_at) > Date.parse(f.created_at) && f.status === "pending" ? "Changed since you sent it · " : ""}“{f.reason}”{f.decided_by && names[f.decided_by] ? ` · ${f.status} by ${names[f.decided_by]}` : ""}{f.decision_note ? ` · ${f.decision_note}` : ""}
                    </div>
                    {f.description && <div className={`mt-1 max-w-md whitespace-pre-line text-xs ${muted}`}>Did: {f.description}</div>}
                  </div>
                  <div className="flex items-center gap-3">
                    <Pill tone={TONE[f.status]}>{f.status}</Pill>
                    {f.status === "pending" && f.kind !== "delete" && <Link href={`/portal/attendance/fix?request=${f.id}`} className={`text-xs ${linkCls}`}>Edit</Link>}
                    {f.status === "pending" && <CancelFix id={f.id} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {myDel.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Deletions I asked for</h2>
          <ul className="mt-3 space-y-2">
            {myDel.map((f) => {
              const s = f.session_id ? byId.get(f.session_id) : null;
              return (
                <li key={f.id} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-semibold text-[color:var(--p-text)]">{names[f.member_id] ?? "Someone"}: {s ? span(s.started_at, s.ended_at, fmt) : "entry already removed"}</div>
                    <div className={`text-xs ${muted}`}>“{f.reason}”{f.decided_by && names[f.decided_by] ? ` · ${f.status} by ${names[f.decided_by]}` : ""}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Pill tone={TONE[f.status]}>{f.status}</Pill>
                    {f.status === "pending" && <CancelFix id={f.id} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </main>
  );
}
