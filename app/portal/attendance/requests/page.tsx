import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireAtt } from "@/lib/attendance-server";
import { FIX_COLS, SESSION_COLS, clock, dayLabel, duration, type FixRow, type SessionRow } from "@/lib/attendance";
import { AttNav } from "../_components/nav";
import { Empty, PageHead, Pill, linkCls, muted, panel, sectionTitle } from "../_components/ui";
import { CancelFix, Decide } from "./Decide";

export const metadata: Metadata = { title: "Requests · Attendance" };

const KIND: Record<string, string> = { in: "Earlier check-in", out: "Check-out time", missing: "Missed session" };
const TONE = { pending: "warn", approved: "ok", declined: "bad", cancelled: "info" } as const;

function span(a: string | null, b: string | null) {
  if (!a) return "–";
  return `${dayLabel(a)} · ${clock(a)} – ${b ? clock(b) : "open"}${b ? ` (${duration(Date.parse(b) - Date.parse(a))})` : ""}`;
}

export default async function RequestsPage() {
  const ctx = await requireAtt("/portal/attendance/requests", ["use", "approve"]);
  const sb = await createClient();
  const canApprove = ctx.can("approve");
  const [{ data: queue }, { data: mine }] = await Promise.all([
    canApprove ? sb.from("att_fix_requests").select(FIX_COLS).eq("status", "pending").order("created_at") : Promise.resolve({ data: [] }),
    sb.from("att_fix_requests").select(FIX_COLS).eq("member_id", ctx.me.id).order("created_at", { ascending: false }).limit(20),
  ]);
  const q = (queue ?? []) as FixRow[];
  const my = (mine ?? []) as FixRow[];
  const sessIds = [...q, ...my].map((f) => f.session_id).filter(Boolean) as string[];
  const { data: sess } = sessIds.length ? await sb.from("att_sessions").select(SESSION_COLS).in("id", sessIds) : { data: [] };
  const byId = new Map(((sess ?? []) as SessionRow[]).map((s) => [s.id, s]));
  const names = await peopleNames(sb, [...q.map((f) => f.member_id), ...my.map((f) => f.decided_by)]);

  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="ATT · Requests" title={canApprove ? "Time fix requests" : "My requests"}>
        {canApprove ? "Approve or decline fixes people asked for. You can change the times before approving." : "Fixes you asked for and what happened to them."}
      </PageHead>
      <AttNav active="requests" ctx={ctx} />

      {canApprove && (
        <section className="mt-6">
          <h2 className={sectionTitle}>Waiting ({q.length})</h2>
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
                      {s && <><dt className={muted}>Now</dt><dd className="text-[color:var(--p-text)]">{span(s.started_at, s.ended_at)}</dd></>}
                      <dt className={muted}>Asked</dt><dd className="font-semibold text-[color:var(--p-text)]">{span(f.want_started_at, f.want_ended_at)}</dd>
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

      {ctx.can("use") && (
        <section className="mt-8">
          <div className="flex items-baseline justify-between">
            <h2 className={sectionTitle}>{canApprove ? "My requests" : "Requests"}</h2>
            <Link href="/portal/attendance/fix" className={`text-sm ${linkCls}`}>Fix a time →</Link>
          </div>
          {!my.length ? <div className="mt-2"><Empty>You haven&apos;t asked for any fixes.</Empty></div> : (
            <ul className="mt-3 space-y-2">
              {my.map((f) => (
                <li key={f.id} className={`${panel} flex flex-wrap items-center justify-between gap-3`}>
                  <div>
                    <div className="text-sm font-semibold text-[color:var(--p-text)]">{KIND[f.kind]}: {span(f.want_started_at, f.want_ended_at)}</div>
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
