import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getSettings, peopleNames, requireAtt, signTrackPhotos } from "@/lib/attendance-server";
import { FIX_COLS, REVIEW_LABEL, SESSION_COLS, clock, dayLabel, duration, type FixRow, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { Empty, PageHead, Pill, linkCls, muted, panel, sectionTitle } from "../_components/ui";
import { CancelFix, Decide, ReviewHours } from "./Decide";

export const metadata: Metadata = { title: "Requests · Attendance" };

const KIND: Record<string, string> = { in: "Earlier check-in", out: "Check-out time", missing: "Missed session" };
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
  const fmt = (await getSettings(sb)).hours_format;
  const [{ data: queue }, { data: mine }, { data: hq }, { data: myTracked }] = await Promise.all([
    canApprove ? sb.from("att_fix_requests").select(FIX_COLS).eq("status", "pending").order("created_at") : Promise.resolve({ data: [] }),
    sb.from("att_fix_requests").select(FIX_COLS).eq("member_id", ctx.me.id).order("created_at", { ascending: false }).limit(20),
    canHours ? sb.rpc("att_track_queue") : Promise.resolve({ data: [] }),
    sb.from("att_sessions").select(SESSION_COLS).eq("member_id", ctx.me.id).eq("kind", "tracked").not("ended_at", "is", null)
      .order("started_at", { ascending: false }).limit(15),
  ]);
  const hours = (hq ?? []) as { id: string; member_id: string; name: string; subteams: string[] | null; started_at: string; ended_at: string; online: boolean; note: string | null; photo_path: string | null }[];
  const photos = await signTrackPhotos(hours.map((h) => h.photo_path));
  const tracked = (myTracked ?? []) as SessionRow[];
  const q = (queue ?? []) as FixRow[];
  const my = (mine ?? []) as FixRow[];
  const sessIds = [...q, ...my].map((f) => f.session_id).filter(Boolean) as string[];
  const { data: sess } = sessIds.length ? await sb.from("att_sessions").select(SESSION_COLS).in("id", sessIds) : { data: [] };
  const byId = new Map(((sess ?? []) as SessionRow[]).map((s) => [s.id, s]));
  const names = await peopleNames(sb, [...q.map((f) => f.member_id), ...my.map((f) => f.decided_by)]);

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Requests" title={canApprove || canHours ? "Requests" : "My requests"}>
        {canApprove || canHours ? "Approve hours people tracked outside meetings, and time fixes. You can't approve your own." : "Your tracked hours and time fixes, and what happened to them."}
      </PageHead>
      <AttNav active="requests" ctx={ctx} />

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
                  <p className="mt-2 whitespace-pre-line rounded bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]">{h.note}</p>
                  {h.photo_path && photos[h.photo_path] && (
                    <a href={photos[h.photo_path]} target="_blank" rel="noreferrer" className="mt-2 block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photos[h.photo_path]} alt={`Photo from ${h.name}`} className="max-h-56 rounded-lg border border-[color:var(--p-border)] object-cover" />
                    </a>
                  )}
                  <div className="mt-3"><ReviewHours id={h.id} /></div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {canApprove && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Time fixes to approve ({q.length})</h2>
          {!q.length ? <div className="mt-2"><Empty>Nothing waiting. Nice.</Empty></div> : (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {q.map((f) => {
                const s = f.session_id ? byId.get(f.session_id) : null;
                return (
                  <article key={f.id} className={panel}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/portal/attendance/people/${f.member_id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{names[f.member_id] ?? "Someone"}</Link>
                        <div className={`text-xs ${muted}`}>{KIND[f.kind]} · asked {dayLabel(f.created_at)}</div>
                      </div>
                      {s?.auto_closed && <Pill tone="warn">auto-closed</Pill>}
                    </div>
                    <dl className="mt-2 grid grid-cols-[70px_1fr] gap-y-1 text-sm">
                      {s && <><dt className={muted}>Now</dt><dd className="text-[color:var(--p-text)]">{span(s.started_at, s.ended_at, fmt)}</dd></>}
                      <dt className={muted}>Asked</dt><dd className="font-semibold text-[color:var(--p-text)]">{span(f.want_started_at, f.want_ended_at, fmt)}</dd>
                      <dt className={muted}>Why</dt><dd className="text-[color:var(--p-text)]">{f.reason}</dd>
                    </dl>
                    <div className="mt-3"><Decide id={f.id} start={f.want_started_at} end={f.want_ended_at} /></div>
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
                <Pill tone={s.review === "approved" ? "ok" : s.review === "declined" ? "bad" : "warn"}>{REVIEW_LABEL[s.review ?? ""] ?? s.review}</Pill>
              </li>
            ))}
          </ul>
          {tracked.some((s) => s.review === "needs_note" || s.review === "declined") && (
            <p className={`mt-2 text-sm ${muted}`}>Add or fix a write-up on <Link className={linkCls} href="/portal/attendance">Attendance home</Link>.</p>
          )}
        </section>
      )}

      {ctx.can("use") && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h2 className={sectionTitle}>My time fixes</h2>
            <Link href="/portal/attendance/fix" className={`text-sm ${linkCls}`}>Fix a time →</Link>
          </div>
          {!my.length ? <div className="mt-2"><Empty>You haven&apos;t asked for any fixes.</Empty></div> : (
            <ul className="mt-3 space-y-2">
              {my.map((f) => (
                <li key={f.id} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-semibold text-[color:var(--p-text)]">{KIND[f.kind]}: {span(f.want_started_at, f.want_ended_at, fmt)}</div>
                    <div className={`text-xs ${muted}`}>
                      “{f.reason}”{f.decided_by && names[f.decided_by] ? ` · ${f.status} by ${names[f.decided_by]}` : ""}{f.decision_note ? ` · ${f.decision_note}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Pill tone={TONE[f.status]}>{f.status}</Pill>
                    {f.status === "pending" && <CancelFix id={f.id} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
