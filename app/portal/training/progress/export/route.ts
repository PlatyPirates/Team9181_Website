import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { canSeeOthers, getTrnContext } from "@/lib/training-server";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote, and stop spreadsheet formulas from running.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) : "");

/** Progress CSV: every learner and module the signed-in member can see (RLS decides). ?module=<id> for one module. */
export async function GET(req: Request) {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response("Sign in first.", { status: 401 });
  const ctx = await getTrnContext(me);
  if (!canSeeOthers(ctx)) return new Response("You can't see other people's progress.", { status: 403 });
  const moduleId = new URL(req.url).searchParams.get("module");
  const sb = await createClient();
  let q = sb.from("trn_progress").select("member_id, module_id, status, started_at, completed_at, seconds_spent, sections_viewed").limit(20000);
  if (moduleId && /^[0-9a-f-]{36}$/i.test(moduleId)) q = q.eq("module_id", moduleId);
  const { data: prog } = await q;
  const rows = (prog ?? []) as { member_id: string; module_id: string; status: string; started_at: string; completed_at: string | null; seconds_spent: number; sections_viewed: string[] }[];
  const memberIds = Array.from(new Set(rows.map((r) => r.member_id)));
  const modIds = Array.from(new Set(rows.map((r) => r.module_id)));
  const [{ data: people }, { data: mods }, { data: atts }] = await Promise.all([
    memberIds.length ? sb.from("profiles").select("id, full_name, username, subteams").in("id", memberIds) : Promise.resolve({ data: [] }),
    modIds.length ? sb.from("trn_modules").select("id, title, areas, section_ids").in("id", modIds) : Promise.resolve({ data: [] }),
    modIds.length ? sb.from("trn_quiz_attempts").select("member_id, module_id, score").in("module_id", modIds).not("submitted_at", "is", null) : Promise.resolve({ data: [] }),
  ]);
  const person = new Map((people ?? []).map((p) => [p.id as string, p]));
  const mod = new Map((mods ?? []).map((m) => [m.id as string, m]));
  const best = new Map<string, number>();
  for (const a of atts ?? []) {
    const k = `${a.member_id}:${a.module_id}`;
    best.set(k, Math.max(best.get(k) ?? 0, Number(a.score ?? 0)));
  }
  const head = ["Learner", "Username", "Subteams", "Module", "Areas", "Status", "Sections viewed", "Started", "Completed", "Minutes", "Best quiz score %"];
  const lines = [head.map(cell).join(",")];
  rows.sort((a, b) => String(person.get(a.member_id)?.full_name ?? "").localeCompare(String(person.get(b.member_id)?.full_name ?? ""))
    || String(mod.get(a.module_id)?.title ?? "").localeCompare(String(mod.get(b.module_id)?.title ?? "")));
  for (const r of rows) {
    const p = person.get(r.member_id);
    const m = mod.get(r.module_id);
    const total = ((m?.section_ids as string[] | undefined) ?? []).length;
    const b = best.get(`${r.member_id}:${r.module_id}`);
    lines.push([
      p?.full_name ?? "", p?.username ?? "", ((p?.subteams as string[] | null) ?? []).join("; "),
      m?.title ?? "", ((m?.areas as string[] | undefined) ?? []).join("; "),
      r.status === "ready" ? "waiting for sign-off" : r.status.replace("_", " "),
      total ? `${r.sections_viewed.length}/${total}` : r.sections_viewed.length,
      day(r.started_at), day(r.completed_at), Math.round(r.seconds_spent / 60), b == null ? "" : Math.round(b),
    ].map(cell).join(","));
  }
  const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return new Response("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="training-progress-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
