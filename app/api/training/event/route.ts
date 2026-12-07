import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { getTrnContext } from "@/lib/training-server";

/** Training modules linked to a calendar event, with the viewer's status, and link options for assigners. */
export async function GET(req: Request) {
  const member = await getMember();
  if (!member || member.status !== "active") return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const eventId = new URL(req.url).searchParams.get("event") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return NextResponse.json({ error: "Unknown event." }, { status: 400 });
  const sb = await createClient();
  const ctx = await getTrnContext(member);
  const canLink = ctx.can("assign") || ctx.can("publish");
  const { data: links, error } = await sb.from("trn_event_modules").select("module_id").eq("event_id", eventId);
  if (error) return NextResponse.json({ linked: [], canLink: false, options: [] });
  const ids = (links ?? []).map((l) => l.module_id as string);
  const [{ data: mods }, { data: prog }, { data: opts }] = await Promise.all([
    ids.length ? sb.from("trn_modules").select("id, title, slug").in("id", ids) : Promise.resolve({ data: [] }),
    ids.length ? sb.from("trn_progress").select("module_id, status").eq("member_id", member.id).in("module_id", ids) : Promise.resolve({ data: [] }),
    canLink ? sb.from("trn_modules").select("id, title").eq("status", "published").order("title") : Promise.resolve({ data: [] }),
  ]);
  const st = new Map((prog ?? []).map((p) => [p.module_id as string, p.status as string]));
  return NextResponse.json({
    linked: (mods ?? []).map((m) => ({ id: m.id, title: m.title, slug: m.slug, status: st.get(m.id as string) ?? "not_started" })),
    canLink,
    options: (opts ?? []).filter((o) => !ids.includes(o.id as string)),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
