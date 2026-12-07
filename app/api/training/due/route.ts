import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";

/** The signed-in member's training due dates in a date range, for their Calendar. */
export async function GET(req: Request) {
  const member = await getMember();
  if (!member || member.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(req.url);
  const start = (url.searchParams.get("start") ?? "").slice(0, 10);
  const end = (url.searchParams.get("end") ?? "").slice(0, 10);
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_assigned_to", { uid: member.id });
  if (error) return NextResponse.json({ items: [] }, { headers: { "Cache-Control": "private, no-store" } });
  const rows = ((data ?? []) as { assignment_id: string; module_id: string | null; track_id: string | null; priority: string; due_on: string | null; status: string }[])
    .filter((a) => a.due_on && a.status !== "completed" && (!start || a.due_on >= start) && (!end || a.due_on < end));
  const modIds = rows.map((r) => r.module_id).filter(Boolean) as string[];
  const trackIds = rows.map((r) => r.track_id).filter(Boolean) as string[];
  const [{ data: mods }, { data: tracks }] = await Promise.all([
    modIds.length ? sb.from("trn_modules").select("id, title, slug").in("id", modIds) : Promise.resolve({ data: [] }),
    trackIds.length ? sb.from("trn_tracks").select("id, title, slug").in("id", trackIds) : Promise.resolve({ data: [] }),
  ]);
  const m = new Map((mods ?? []).map((x) => [x.id as string, x]));
  const t = new Map((tracks ?? []).map((x) => [x.id as string, x]));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const items = rows.flatMap((r) => {
    const target = r.module_id ? m.get(r.module_id) : t.get(r.track_id ?? "");
    if (!target) return [];
    return [{
      id: r.assignment_id,
      title: `Training due: ${target.title as string}`,
      date: r.due_on!,
      url: r.module_id ? `/portal/training/m/${target.slug as string}` : `/portal/training/t/${target.slug as string}`,
      overdue: r.due_on! < today,
      required: r.priority === "required",
    }];
  });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
}
