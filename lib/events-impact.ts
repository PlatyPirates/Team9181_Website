import "server-only";
import { DateTime } from "luxon";
import { createClient } from "@/utils/supabase/server";
import type { HoursAs } from "@/lib/events";

export interface ImpactEvent {
  id: string; title: string; type_key: string; starts_at: string; status: string; crew: number; hours: number;
  /** Set when a Lead chose what this event's hours count as; otherwise the event type decides. */
  hours_as: HoursAs | null;
  reached: number | null; reached_estimate: boolean; audience: string[] | null; partners: string | null; outcome: string | null;
}
export interface MemberHours { member_id: string; name: string; role: string; events: number; service: number; outreach: number; competition: number; no_shows: number }

/** School year Aug 1 – Jul 31 containing today, or the one starting in `year`. */
export function seasonRange(year?: string | null) {
  const now = DateTime.now().setZone("America/Chicago");
  const y = year && /^\d{4}$/.test(year) ? Number(year) : now.month >= 8 ? now.year : now.year - 1;
  return { year: y, from: `${y}-08-01`, to: `${y + 1}-07-31`, label: `${y}-${String((y + 1) % 100).padStart(2, "0")}` };
}

export async function loadImpact(from: string, to: string) {
  const sb = await createClient();
  const [{ data: ev, error: e1 }, { data: mh, error: e2 }] = await Promise.all([
    sb.rpc("evt_impact", { p_from: from, p_to: to }),
    sb.rpc("evt_member_hours", { p_from: from, p_to: to }),
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);
  const { data: as } = await sb.from("evt_events").select("id, hours_as").eq("status", "done").not("hours_as", "is", null);
  const hoursAs = new Map((as ?? []).map((r) => [r.id as string, r.hours_as as HoursAs]));
  const events = ((ev ?? []) as ImpactEvent[]).map((e) => ({ ...e, hours_as: hoursAs.get(e.id) ?? null, crew: Number(e.crew), hours: Number(e.hours) }));
  const members = ((mh ?? []) as MemberHours[]).map((m) => ({
    ...m, events: Number(m.events), service: Number(m.service), outreach: Number(m.outreach), competition: Number(m.competition), no_shows: Number(m.no_shows),
  }));
  return { events, members };
}
