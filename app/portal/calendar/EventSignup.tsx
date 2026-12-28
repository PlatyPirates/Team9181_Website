"use client";
import { useEffect, useState } from "react";
import { STATUS_LABEL, type EvtStatus } from "@/lib/events";
import { btnCta, hintBox, labelCls, muted } from "./styles";

export interface TeamEventInfo {
  event: { id: string; status: EvtStatus; type: string; going: number; manages: boolean; missing: string[] } | null;
  canCreate: boolean;
  types: { key: string; name: string }[];
}

/** Whether a Calendar event (or, without an id, a new one) is or can be a team event. */
export async function fetchTeamEvent(eventId: string | null, occ: string): Promise<TeamEventInfo | null> {
  const q = new URLSearchParams(eventId ? { event: eventId, occ } : {});
  const r = await fetch(`/api/events/for-calendar?${q}`, { cache: "no-store" });
  return r.ok ? ((await r.json()) as TeamEventInfo) : null;
}

/** The Team Events side of an event in the panel (only when there is one, or you can make one). */
export default function EventSignup({ eventId, occ, onLoaded }: { eventId: string; occ: string; onLoaded: (linked: boolean) => void }) {
  const [data, setData] = useState<TeamEventInfo | null>(null);
  useEffect(() => {
    let alive = true;
    fetchTeamEvent(eventId, occ)
      .then((j) => {
        if (!alive || !j) return;
        setData(j);
        onLoaded(Boolean(j.event));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [eventId, occ, onLoaded]);
  if (!data || (!data.event && !data.canCreate)) return null;
  const link = "text-sm text-[color:var(--p-accent)] underline-offset-2 hover:underline";
  const ev = data.event;
  const live = ev && ["draft", "open", "closed"].includes(ev.status);
  const todo = ev && live && ev.manages && (ev.status === "draft" || ev.missing.length > 0);
  return (
    <div>
      <dt className={labelCls}>Team Events</dt>
      <dd>
        {!ev ? (
          <a href={`/portal/events/link?event=${eventId}&occ=${encodeURIComponent(occ)}`} className={link}>+ Make this a team event</a>
        ) : todo ? (
          <div className={`${hintBox} grid gap-2`}>
            <p className="font-semibold">{ev.status === "draft" ? "The team event is a draft. It isn't published yet." : "The team event still needs some details."}</p>
            {ev.missing.length > 0 && <p className={`text-xs ${muted}`}>Still empty: {ev.missing.join(", ")}.</p>}
            <div className="flex flex-wrap items-center gap-3">
              <a href={`/portal/events/${ev.id}/edit`} className={`${btnCta} no-underline`}>{ev.status === "draft" ? "Finish and publish it" : "Fill in the rest"}</a>
              <a href={`/portal/events/${ev.id}`} className={link}>See its page</a>
            </div>
          </div>
        ) : (
          <a href={`/portal/events/${ev.id}`} className={`${link} font-semibold`}>
            Open the team event · {STATUS_LABEL[ev.status]}{ev.status === "open" ? ` · ${ev.going} going` : ""}
          </a>
        )}
      </dd>
    </div>
  );
}
