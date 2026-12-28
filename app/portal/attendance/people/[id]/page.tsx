import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { currentSeason, getSeasons, getSettings, peopleNames, requireAtt, sumHours, dayStartIso } from "@/lib/attendance-server";
import { SESSION_COLS, clock, counts, dayLabel, hours, type SessionRow } from "@/lib/attendance";
import { AttPage } from "../../_components/nav";
import { SessionTable } from "../../_components/sessions";
import { Choices, Stat, linkCls, muted, panel, sectionTitle } from "../../_components/kit";
import { RANGES, pickRange } from "../../_components/range";
import { AddSession, EditSession } from "./Edit";

export const metadata: Metadata = { title: "Person · Attendance / Hours" };

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string; edit?: string }> }) {
  const { id } = await params;
  const ctx = await requireAtt(`/portal/attendance/people/${id}`, ["see_history", "metrics", "edit_sessions"]);
  const q = await searchParams;
  const sb = await createClient();
  const { data: person } = await sb.from("profiles").select("id, full_name, username, role").eq("id", id).maybeSingle();
  if (!person) notFound();
  const [settings, seasons] = await Promise.all([getSettings(sb), getSeasons(sb)]);
  const r = pickRange(q, currentSeason(seasons));
  const canEdit = ctx.can("edit_sessions");
  const [{ data }, { data: log }] = await Promise.all([
    sb.from("att_sessions").select(SESSION_COLS).eq("member_id", id).gte("started_at", dayStartIso(r.from)).order("started_at", { ascending: false }).limit(500),
    sb.from("att_session_log").select("id, action, old_started_at, old_ended_at, new_started_at, new_ended_at, actor_id, reason, at").eq("member_id", id).order("at", { ascending: false }).limit(30),
  ]);
  const rows = (data ?? []) as SessionRow[];
  const editing = canEdit && q.edit ? rows.find((s) => s.id === q.edit) ?? null : null;
  const logRows = (log ?? []) as { id: number; action: string; old_started_at: string | null; old_ended_at: string | null; new_started_at: string | null; new_ended_at: string | null; actor_id: string | null; reason: string | null; at: string }[];
  const names = await peopleNames(sb, logRows.map((l) => l.actor_id));
  const name = (person.full_name as string) || (person.username as string);
  const total = sumHours(rows, settings.online_rate);
  const days = new Set(rows.filter((x) => counts(x)).map((x) => new Date(x.started_at).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }))).size;
  const t = (a: string | null, b: string | null) => (a ? `${dayLabel(a)} ${clock(a)}–${b ? clock(b) : "open"}` : "–");

  return (
    <AttPage active="people" ctx={ctx} title={name}
      sub={<Link href="/portal/attendance/people" className={linkCls}>← People</Link>}
      actions={<Choices active={r.key} items={RANGES.map((x) => ({ ...x, href: `/portal/attendance/people/${id}?range=${x.key}` }))} />}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={r.label} value={hours(total, settings.hours_format)} />
        <Stat label="Days" value={days} />
        <Stat label="Forgot to check out" value={rows.filter((x) => x.auto_closed).length} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0">
          <h2 className={`${sectionTitle} mb-2`}>Sessions</h2>
          <SessionTable rows={rows} editHref={canEdit ? (s) => `?range=${r.key}&edit=${s.id}` : undefined} fmt={settings.hours_format}
            deletable={person.id === ctx.me.id ? "own" : person.role === "student" && ["mentor", "lead"].includes(ctx.me.role) ? "ask" : undefined} />
        </section>
        {canEdit && (
          <aside className="space-y-4">
            {editing && <EditSession key={editing.id} s={editing} />}
            <AddSession member={id} />
          </aside>
        )}
      </div>
      {logRows.length > 0 && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>Change log</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {logRows.map((l) => (
              <li key={l.id} className="text-[color:var(--p-text)]">
                <span className={muted}>{dayLabel(l.at)} {clock(l.at)} · </span>
                <b>{l.action}</b> {l.old_started_at || l.old_ended_at ? `${t(l.old_started_at, l.old_ended_at)} → ` : ""}{t(l.new_started_at, l.new_ended_at)}
                <span className={muted}>{l.actor_id ? ` · ${names[l.actor_id] ?? "someone"}` : ""}{l.reason ? ` · ${l.reason}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AttPage>
  );
}
