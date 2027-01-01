"use client";
import { useEffect, useState } from "react";
import { BASE, listHref, type Card } from "@/lib/checklists";
import { rpc } from "@/lib/inventory-client";
import { labelCls } from "./styles";

/** The Checklists app's lists for this date, in the event panel. */
export default function EventChecklists({ eventId, occurrence }: { eventId: string; occurrence: string }) {
  const [data, setData] = useState<{ starts: boolean; lists: Card[] } | null>(null);
  useEffect(() => {
    let live = true;
    rpc<{ starts: boolean; lists: Card[] } | null>("chk_calendar", { p_cal: eventId, p_occ: occurrence }).then((d) => { if (live) setData(d); }).catch(() => {});
    return () => { live = false; };
  }, [eventId, occurrence]);
  if (!data || (!data.lists.length && !data.starts)) return null;
  return (
    <div>
      <dt className={labelCls}>Checklists</dt>
      <dd className="mt-1 grid gap-1 text-sm">
        {data.lists.map((l) => { const r = l.rounds.find((x) => x.id === l.cur) ?? l.rounds[0]!; return (
          <div key={l.id} className="flex flex-wrap items-center gap-x-2"><a href={listHref(l.id)} className="min-w-0 break-words font-semibold text-[color:var(--p-accent)] underline">{l.title}</a><span className="text-xs text-[color:var(--p-text-muted)]">{l.finished_at ? "finished" : `${r.done} of ${r.total} done${r.stuck ? `, ${r.stuck} stuck` : ""}`}</span></div>); })}
        {data.starts && <a href={`${BASE}/new?cal=${eventId}${occurrence ? `&occ=${encodeURIComponent(occurrence)}` : ""}`} className="w-fit text-[color:var(--p-accent)] underline">Start a checklist</a>}
      </dd>
    </div>
  );
}
