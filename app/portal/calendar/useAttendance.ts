"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Attendance, type Answer, type AskEvent, type AttendanceData } from "@/lib/calendar/attendance";
import type { CalendarContext } from "@/lib/calendar/types";
import { createClient } from "@/utils/supabase/client";

/** Who's coming between two times, straight from Supabase (0108). null while loading, or before the migration is run. */
export default function useAttendance(ctx: CalendarContext, from: string | null, to: string | null) {
  const [data, setData] = useState<AttendanceData | null>(null);
  const [missing, setMissing] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    if (!from || !to) return;
    let alive = true;
    void createClient().rpc("cal_attendance", { p_from: from, p_to: to }).then(({ data: d, error }) => {
      if (!alive) return;
      if (d) setData(d as AttendanceData);
      setMissing(error?.code === "PGRST202");
    });
    return () => { alive = false; };
  }, [from, to, version]);

  const att = useMemo(() => (data ? new Attendance(data, ctx.groups, ctx.categories) : null), [data, ctx.groups, ctx.categories]);
  return { att, missing, reload };
}

/** Who the ✓ ✕ ? on the calendar is for: me, or my student when I'm a parent. */
export const answersFor = (ctx: CalendarContext) => (ctx.me.role === "parent" && ctx.students[0] ? ctx.students[0].id : ctx.me.id);

/** The people I can answer for. */
export const answerers = (ctx: CalendarContext) => [{ id: ctx.me.id, label: "Me" }, ...ctx.students.map((s) => ({ id: s.id, label: s.full_name || s.username }))];

const failed = (e: { message: string; code?: string } | null) => (e ? (e.code === "PGRST202" ? "The portal's database needs an update first. Ask a Lead to run 0108." : e.message) || "Couldn't save. Try again." : null);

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
