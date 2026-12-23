"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { clock, hours, type HoursFormat } from "@/lib/attendance";
import { labelCls, muted } from "./styles";

interface Person { id: string; name: string; online: boolean; in?: string; out?: string | null; hours?: number }
interface Data { show: boolean; live: boolean; times?: boolean; fmt?: HoursFormat; people: Person[] }
const REFRESH_MS = 30_000;

/**
 * Who's checked in to a meeting happening now, or who came to a past one, in
 * person and online (0064). People with the "Meeting times" permission also get
 * check-in and check-out times and hours (0065). Asks Supabase directly, so it uses no server time.
 */
export default function EventAttended({ eventId, occurrence }: { eventId: string; occurrence: string }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sb = createClient();
    const load = async () => {
      const { data: d, error } = await sb.rpc("att_meeting_people", { p_event: eventId, p_occ: occurrence || null });
      if (!alive) return;
      const next = error ? null : (d as Data | null);
      if (next) setData(next);
      // Keep a live list current while the panel is open.
      if (next?.live) timer = setTimeout(() => void load(), REFRESH_MS);
    };
    void load();
    return () => { alive = false; clearTimeout(timer); };
  }, [eventId, occurrence]);
  if (!data?.show) return null;
  const { live, people, times } = data;
  const lists = [
    { label: "In person", who: people.filter((p) => !p.online) },
    { label: "Online", who: people.filter((p) => p.online) },
  ].filter((l) => l.who.length);
  return (
    <div>
      <dt className={labelCls}>{live ? "Checked in now" : "Who attended"}{people.length ? ` (${people.length})` : ""}</dt>
      <dd className="grid gap-1 text-[color:var(--p-text)]">
        {!lists.length && <span className={muted}>{live ? "Nobody is checked in yet." : "Nobody checked in."}</span>}
        {lists.map((l) => (
          times ? (
            <div key={l.label}>
              <strong>{l.label} ({l.who.length})</strong>
              <ul>
                {l.who.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
                    <span>{p.name}</span>
                    <span className={`tabular-nums ${muted}`}>
                      {clock(p.in)} – {p.out ? clock(p.out) : "now"} · {hours(p.hours, data.fmt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p key={l.label}><strong>{l.label} ({l.who.length}):</strong> {l.who.map((p) => p.name).join(", ")}</p>
          )
        ))}
      </dd>
    </div>
  );
}
