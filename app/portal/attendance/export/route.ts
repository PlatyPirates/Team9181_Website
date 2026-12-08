// CSV of sessions. Members can export their own (?me=1); People/Metrics viewers export everyone in a range.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { getAttContext, dayStartIso, peopleNames } from "@/lib/attendance-server";
import { addDays, todayYmd, toLocalInput, type SessionRow, SESSION_COLS } from "@/lib/attendance";

const csv = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s;
};

export async function GET(req: NextRequest) {
  const me = await getMember();
  if (!me || me.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const ctx = await getAttContext(me);
  const sp = req.nextUrl.searchParams;
  const mine = sp.get("me") === "1";
  if (!mine && !ctx.can("see_history") && !ctx.can("metrics")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  const from = ymd.test(sp.get("from") ?? "") ? sp.get("from")! : addDays(todayYmd(), -90);
  const to = ymd.test(sp.get("to") ?? "") ? sp.get("to")! : todayYmd();
  const sb = await createClient();
  let q = sb.from("att_sessions").select(SESSION_COLS).gte("started_at", dayStartIso(from)).lt("started_at", dayStartIso(addDays(to, 1))).order("started_at").limit(20000);
  if (mine) q = q.eq("member_id", me.id);
  const { data } = await q;
  const rows = (data ?? []) as SessionRow[];
  const names = await peopleNames(sb, rows.map((r) => r.member_id));
  const lines = [["Name", "Day", "Checked in", "Checked out", "Hours", "Online", "How", "Auto-closed", "Counted", "Note"].join(",")];
  for (const r of rows) {
    const h = r.ended_at ? ((Date.parse(r.ended_at) - Date.parse(r.started_at)) / 3600000).toFixed(2) : "";
    lines.push([names[r.member_id] ?? r.member_id, toLocalInput(r.started_at).slice(0, 10), toLocalInput(r.started_at).replace("T", " "), toLocalInput(r.ended_at).replace("T", " "),
      h, r.online ? "yes" : "", r.source, r.auto_closed ? "yes" : "", r.excluded ? "no" : "yes", r.exclude_reason ?? ""].map(csv).join(","));
  }
  return new NextResponse(lines.join("\n") + "\n", {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="attendance-${from}-to-${to}.csv"`, "Cache-Control": "no-store" },
  });
}
