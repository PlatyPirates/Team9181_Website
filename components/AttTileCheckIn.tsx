"use client";
// "Check in" on the Attendance tile of the portal home, shown only while a meeting's
// check-in window is open (by the browser clock, so it appears and disappears without
// reloading). Calls Supabase directly, like the Attendance home button.
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { celebratePunch, type PunchAnswer } from "@/lib/celebrate";
import { useWindowOpen } from "@/app/portal/attendance/_components/live";
import type { MeetingWindow } from "@/lib/attendance";

export default function AttTileCheckIn({ meeting, inMeeting, blocked }: { meeting: MeetingWindow; inMeeting: boolean; blocked: boolean }) {
  const open = useWindowOpen(meeting);
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(inMeeting ? "done" : "idle");
  const [err, setErr] = useState<string | null>(null);
  // Once checked in the tile's green "On deck for …" note says so; no button needed.
  if (!open || state === "done") return null;
  if (blocked) {
    return <Link href="/portal/here?scan=in" prefetch={false} className="rounded-full bg-[#15803d] px-3 py-1 text-xs font-bold text-white no-underline shadow">Scan the kiosk to check in</Link>;
  }
  const go = async () => {
    setState("busy");
    const { data, error } = await createClient().rpc("att_check", { p_action: "in", p_online: false });
    const r = data as PunchAnswer | null;
    if (error || r?.kind !== "meeting") { setErr(error?.message ?? "Check-in just closed."); setState("error"); return; }
    setState("done");
    celebratePunch("in", r);
    router.refresh();
  };
  return (
    <span className="flex flex-col items-end gap-1">
      <button type="button" onClick={go} disabled={state === "busy"} title={`Check in to ${meeting.title}`}
        className="rounded-lg bg-[#15803d] px-4 py-2 text-sm font-extrabold text-white shadow-md hover:bg-[#126b33] disabled:opacity-60">
        {state === "busy" ? "…" : "Check in"}
      </button>
      {err && <span className="max-w-[12rem] rounded bg-[color:var(--p-surface)] px-1 text-right text-[0.65rem] text-[color:var(--p-error-text)]">{err}</span>}
    </span>
  );
}
