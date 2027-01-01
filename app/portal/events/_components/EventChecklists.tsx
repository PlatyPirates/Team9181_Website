"use client";
// The Checklists app's lists for this event: how far along they are, and a button to start one.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BASE, dueText, isLate, listHref, type Card } from "@/lib/checklists";
import { rpc, useChkPing } from "@/lib/checklists-client";
import { btnGhost, muted, panel, sectionTitle } from "./ui";

interface Data { starts: boolean; lists: (Card & { mine: number })[]; templates: { id: string; name: string }[] }

export function EventChecklists({ eventId, closed }: { eventId: string; /** Cancelled: nothing new is started. */ closed: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => { rpc<Data | null>("chk_event", { p_event: eventId }).then(setData).catch(() => {}); }, [eventId]);
  useEffect(() => { load(); }, [load]);
  useChkPing(load);
  if (!data || (!data.lists.length && (!data.starts || closed))) return null;
  const mine = data.lists.reduce((n, l) => n + l.mine, 0);
  return (
    <section aria-label="Checklists" id="checklists" className="scroll-mt-20">
      <h2 className={sectionTitle}>Checklists</h2>
      <div className={`${panel} mt-3 grid gap-3 text-sm`}>
        {mine > 0 && <p className="!m-0"><Link href={`${BASE}/mine`} className="font-semibold underline">You have {mine} item{mine === 1 ? "" : "s"} left</Link></p>}
        {data.lists.map((l) => { const r = l.rounds.find((x) => x.id === l.cur) ?? l.rounds[0]!; return (
          <div key={l.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3"><Link href={listHref(l.id)} className="min-w-0 break-words text-base font-bold">{l.title}</Link><span className={muted}>{l.finished_at ? "Finished" : r.due ? <span className={r.must && isLate(r.due) ? "font-semibold text-[color:var(--p-error-text)]" : ""}>{r.name} by {dueText(r.due)}</span> : ""}</span></div>
            <div role="progressbar" aria-label={`${l.title}, ${r.name}`} aria-valuemin={0} aria-valuemax={r.total} aria-valuenow={r.done} className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-[color:var(--t-chip)]"><span className="bg-[#15803d]" style={{ width: `${r.total ? (100 * r.done) / r.total : 0}%` }} /><span className="bg-[#d97706]" style={{ width: `${r.total ? (100 * r.stuck) / r.total : 0}%` }} /></div>
            <p className={`!mb-0 !mt-1 ${muted}`}>{l.rounds.length > 1 ? `${r.name}: ` : ""}{r.done} of {r.total} done{r.stuck ? `, ${r.stuck} stuck` : ""}</p>
          </div>); })}
        {!data.lists.length && <p className={`!m-0 ${muted}`}>Pack-up, robot prep and pit set-up lists for this event go here.</p>}
        {data.starts && !closed && <div className="flex flex-wrap gap-2">{data.templates.slice(0, 4).filter((t) => !data.lists.some((l) => l.template === t.id)).map((t) => <Link key={t.id} href={`${BASE}/new?event=${eventId}&template=${t.id}`} className={btnGhost}>Start {t.name}</Link>)}<Link href={`${BASE}/new?event=${eventId}`} className={btnGhost}>{data.templates.length ? "Something else" : "Start a list"}</Link></div>}
      </div>
    </section>
  );
}
