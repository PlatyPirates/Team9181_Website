"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Attendance, type Answer, type AskEvent, type AttendanceData, type Side } from "@/lib/calendar/attendance";
import type { CalendarContext } from "@/lib/calendar/types";
import { keepOut, keptOut } from "@/lib/calendar/kept";
import { createClient } from "@/utils/supabase/client";

interface Loaded { from: number; to: number; data: AttendanceData }
const DAY = 86400000;

let sides: Promise<Map<string, Side>> | null = null;
/** Who's a student, a mentor or a parent. Asked for once. Without it, everyone's in one list. */
const loadSides = () => (sides ??= Promise.resolve(createClient().from("profiles").select("id, role")).then(({ data }) => {
  if (!data) sides = null;
  return new Map((data ?? []).map((p) => [p.id as string, p.role === "student" || p.role === "parent" ? p.role : "mentor"]));
}).catch(() => { sides = null; return new Map<string, Side>(); }));

/**
 * Who's coming between two times, straight from Supabase (0108). null while loading, or before the migration is run.
 * save = the Calendar app: it asks for about three months at a time, so swiping doesn't wait, and keeps a copy on the device.
 */
export default function useAttendance(ctx: CalendarContext, from: string | null, to: string | null, save = false) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [missing, setMissing] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const a = from ? Date.parse(from) : 0, b = to ? Date.parse(to) : 0;
  const covers = (x: { from: number; to: number } | null) => x !== null && x.from <= a && x.to >= b;
  // The stretch to ask for: what's loaded if that has these days, else a new one.
  const [ask, setAsk] = useState<{ from: number; to: number } | null>(null);
  if (from && to && (save ? !covers(ask) : ask?.from !== a || ask.to !== b)) setAsk(save ? { from: a - 7 * DAY, to: Math.max(b, a + 92 * DAY) } : { from: a, to: b });

  useEffect(() => {
    if (!ask) return;
    let alive = true, fresh = false;
    if (save) void Promise.resolve(keptOut<AttendanceData>(ask.from + 7 * DAY, ask.from + 49 * DAY)).then((had) => { if (alive && had && !fresh) setLoaded(had); });
    void Promise.all([createClient().rpc("cal_attendance", { p_from: new Date(ask.from).toISOString(), p_to: new Date(ask.to).toISOString() }), loadSides()]).then(([{ data: got, error }, side]) => {
      if (!alive) return;
      const d = got && { ...(got as AttendanceData), people: (got as AttendanceData).people.map((p) => ({ ...p, side: side.get(p.id) })) };
      if (d) { fresh = true; setLoaded({ ...ask, data: d }); if (save) keepOut(ask.from, ask.to, d); }
      setMissing(error?.code === "PGRST202");
    });
    return () => { alive = false; };
  }, [ask, version, save]);

  // Never count with days that aren't loaded: everyone would look like they're coming.
  const data = covers(loaded) ? loaded!.data : null;
  const att = useMemo(() => (data ? new Attendance(data, ctx.groups, ctx.categories) : null), [data, ctx.groups, ctx.categories]);
  return { att, missing, reload };
}

/** Who the ✓ ✕ ? on the calendar is for: me, or my student when I'm a parent. */
export const answersFor = (ctx: CalendarContext) => (ctx.me.role === "parent" && ctx.students[0] ? ctx.students[0].id : ctx.me.id);

/** The people I can answer for. */
export const answerers = (ctx: CalendarContext) => [{ id: ctx.me.id, label: "Me" }, ...ctx.students.map((s) => ({ id: s.id, label: s.full_name || s.username }))];

const failed = (e: { message: string; code?: string } | null) => (e ? (e.code === "PGRST202" ? "The portal's database needs an update first. Ask a Lead to run 0108." : /fetch|network|load failed/i.test(e.message) ? "No connection, so that wasn't saved. Try again when you're online." : e.message) || "Couldn't save. Try again." : null);

export async function saveStatus(e: Pick<AskEvent, "eventId" | "occurrence">, who: string, answer: Answer | null, at?: string | null, note?: string | null, share = false) {
  const { error } = await createClient().rpc("cal_set_status", { p_event: e.eventId, p_occ: e.occurrence, p_user: who, p_status: answer, p_at: at || null, p_note: note || null, p_share: share });
  return failed(error);
}
export async function blockDates(who: string, from: string, to: string, kind: "away" | "late" | "early", at: string | null, note: string, share: boolean) {
  const { error } = await createClient().rpc("cal_block_dates", { p_user: who, p_from: from, p_to: to, p_kind: kind, p_at: at, p_note: note || null, p_share: share });
  return failed(error);
}
export async function shareNote(id: string, share: boolean) {
  const { error } = await createClient().rpc("cal_share_note", { p_id: id, p_share: share });
  return failed(error);
}
export async function unblock(id: string) {
  const { error } = await createClient().rpc("cal_unblock", { p_id: id });
  return failed(error);
}
