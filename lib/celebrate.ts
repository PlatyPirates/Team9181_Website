"use client";
// The big "You're checked in" / "You're checked out" screen (components/Celebration.tsx). Any check-in button
// calls celebratePunch() with what the database answered; the CelebrationHost on the page shows it, so it
// stays up even if the button that started it is gone after a refresh.
import { createClient } from "@/utils/supabase/client";
import { duration, type Celebrate, type HoursFormat } from "@/lib/attendance";

export interface Moment {
  what: "in" | "out";
  /** First names. Empty: the host fills in who is signed in. */
  names: string[];
  at: string;
  /** The meeting on the way in, how long they were here on the way out. */
  note?: string;
  /** A scan did it, without a button press. */
  auto?: boolean;
}
type Show = (list: Moment[], style: Exclude<Celebrate, "off">) => void;

let host: Show | null = null;
/** Called by the CelebrationHost that is on the page. */
export function setHost(show: Show) {
  host = show;
  return () => { if (host === show) host = null; };
}

export function celebrate(list: Moment[], style: Celebrate) {
  if (style !== "off" && list.length) host?.(list, style);
}

/** What att_check(), att_auto_scan() and att_kiosk_punch() answer, as far as this needs it. */
export interface PunchAnswer {
  kind?: string; already?: boolean; dropped?: boolean; minutes?: number; meeting?: string | null;
  session?: { started_at: string; ended_at: string | null };
}

/** Only for real check-ins and check-outs: tracked hours (outside meetings) have neither. */
export const isPunch = (r: PunchAnswer | null | undefined) => r?.kind === "meeting" && !r.already;

export async function celebratePunch(what: "in" | "out", r: PunchAnswer | null | undefined, o: { name?: string; auto?: boolean; fmt?: HoursFormat; style?: Celebrate } = {}) {
  if (!r || !isPunch(r)) return;
  const at = (what === "in" ? r.session?.started_at : r.session?.ended_at) ?? new Date().toISOString();
  const note = what === "in" ? r.meeting ?? undefined : r.dropped ? "Under 2 minutes, so it isn't counted" : r.minutes != null ? `${duration(r.minutes * 60000, o.fmt)} on deck` : undefined;
  let { style, name } = o;
  if (!style) {
    // "*" so this still works before the migration that adds the setting.
    const sb = createClient();
    const me = (await sb.auth.getSession()).data.session?.user.id;
    const [{ data: s }, { data: p }] = await Promise.all([
      sb.from("att_settings").select("*").maybeSingle(),
      sb.from("profiles").select("preferred_name").eq("id", me ?? "").maybeSingle(),
    ]);
    style = (s as { celebrate?: Celebrate } | null)?.celebrate ?? "fun";
    name ??= (p?.preferred_name as string | null) ?? undefined;
  }
  celebrate([{ what, names: name ? [name.split(" ")[0]] : [], at, note, auto: o.auto }], style);
}
