"use client";
// Who changed which permission, newest first. The database keeps the lines (perm_log, 0092), whichever page the change was made on.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { box, lbl } from "@/components/portal/look";
import { appInfo, historyHref, type HistoryApp } from "@/lib/settings";
import { EVT_ROLE_KEYS, SCT_ROLE_KEYS } from "@/lib/events";
import { ROLE_KEYS } from "@/lib/funding";
import { scopeLabel } from "@/lib/profile";
import { AppChip } from "./shell";

type Value = "on" | "off" | "role";
export interface HistoryRow {
  id: number; at: string; by: string | null; app: HistoryApp; user_id: string | null; person: string | null; role_key: string | null;
  perm: string; label: string; was: Value | null; now: Value; until: string | null; note: string | null;
}

const TZ = "America/Chicago";
const dayOf = (at: string) => new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: TZ });
const timeOf = (at: string) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const endOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
/** Apps with one role for captains and sub-team leads name it differently from the ones that split them. */
const SPLIT = ["events", "scouting", "documentation", "tasks", "checklists", "dashboard"];
const roleName = (app: string, key: string) => (app === "scouting" ? SCT_ROLE_KEYS : SPLIT.includes(app) ? EVT_ROLE_KEYS : ROLE_KEYS).find((r) => r.key === key)?.label ?? key;

/** Several boxes changed in one save read as one line. */
function grouped(rows: HistoryRow[]) {
  const out: (HistoryRow & { labels: string[] })[] = [];
  const same = ["at", "by", "app", "user_id", "role_key", "now", "until", "note"] as const;
  for (const r of rows) {
    const label = r.app === "profile" ? scopeLabel(r.perm) : r.label;
    const g = out.at(-1);
    if (g && same.every((k) => g[k] === r[k])) g.labels.unshift(label);
    else out.push({ ...r, labels: [label] });
  }
  return out;
}

function Line({ r }: { r: HistoryRow & { labels: string[] } }) {
  const what = <b className="font-semibold">{r.labels.join(", ")}</b>;
  const who = r.user_id ? <Link href={`/portal/settings/permissions?view=person&who=${r.user_id}`} className="font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!">{r.person ?? "someone"}</Link>
    : <>everyone with the role <b className="font-semibold">{roleName(r.app, r.role_key!)}</b></>;
  const until = r.until ? ` until ${endOf(r.until)}` : "";
  let text: ReactNode;
  if (r.app === "profile") text = <>{r.now === "on" ? "gave" : "took"} private profile access ({what}) {r.now === "on" ? "to" : "from"} {who}{r.note ? `, for ${r.note}` : ""}{until}</>;
  else if (r.now === "role") text = <>set {what} back to the same as their role for {who}</>;
  else if (r.was === r.now) text = <>changed the end date of {what} ({r.now}) for {who} to {r.until ? endOf(r.until) : "never"}</>;
  else text = <>turned {what} {r.now} for {who}{until}</>;
  return <>{r.by ?? "Someone who left"} {text}</>;
}

export default function History({ rows, apps, people, app, who, older, paged }: {
  rows: HistoryRow[]; apps: HistoryApp[]; people: { id: string; name: string }[]; app?: HistoryApp; who?: string; older: number | null; paged: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (a?: string, w?: string) => start(() => router.push(historyHref({ app: a, who: w })));
  const pick = "w-full min-w-0 rounded-[10px] border border-[color:var(--t-band-line)] bg-[color:var(--p-input-bg)] px-3 py-2 text-sm text-[color:var(--p-text)] sm:w-60";
  const days: { day: string; lines: ReturnType<typeof grouped> }[] = [];
  for (const r of grouped(rows)) {
    const day = dayOf(r.at);
    if (days.at(-1)?.day === day) days.at(-1)!.lines.push(r); else days.push({ day, lines: [r] });
  }
  const more = "text-sm font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!";
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select aria-label="App" value={app ?? ""} disabled={pending} onChange={(e) => go(e.target.value, who)} className={pick}>
          <option value="">Every app you manage</option>
          {apps.map((k) => <option key={k} value={k}>{k === "profile" ? "Private profile access" : appInfo(k).title}</option>)}
        </select>
        <select aria-label="Person" value={who ?? ""} disabled={pending} onChange={(e) => go(app, e.target.value)} className={pick}>
          <option value="">Everyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {(app || who) && <button type="button" disabled={pending} onClick={() => go()} className="cursor-pointer text-[13px] font-semibold text-[color:var(--p-accent)] hover:underline">Clear</button>}
      </div>
      {days.map((d) => (
        <section key={d.day} className="mb-4">
          <h2 className={`${lbl} mb-2`}>{d.day}</h2>
          <ul className={`${box} !m-0 list-none divide-y divide-[color:var(--t-row-line)] !p-0`}>
            {d.lines.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-[14px] py-3 text-sm sm:px-[18px]">
                <AppChip app={r.app} />
                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <Line r={r} />
                  <span className="block text-[13px] text-[color:var(--t-muted)]">{r.app === "profile" ? "Profile" : appInfo(r.app).title} · {timeOf(r.at)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!rows.length && <p className={`${box} !m-0 px-[18px] py-4 text-sm text-[color:var(--t-muted)]`}>{paged ? "Nothing older." : app || who ? "No changes match that." : "No changes yet."}</p>}
      <div className="flex flex-wrap justify-between gap-3">
        {paged ? <Link href={historyHref({ app, who })} className={more}>← Newest</Link> : <span />}
        {older && <Link href={historyHref({ app, who, before: older })} className={more}>Older changes →</Link>}
      </div>
    </>
  );
}
