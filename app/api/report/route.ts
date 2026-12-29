import { createHmac } from "node:crypto";
import { after, NextResponse } from "next/server";
import { getAuthUser, getMember, roleLabel } from "@/lib/auth";
import { put } from "@/lib/files";
import { PORTAL_APPS } from "@/lib/portal-apps";
import { MAX_SHOTS, REPORT_KINDS, REPORT_PRIORITIES, SHOT_LIMIT } from "@/lib/reports";
import { publicReports } from "@/lib/reports-server";
import { siteUrl } from "@/lib/calendar/notify";
import { sendTaskAlerts } from "@/lib/tasks-notify";
import { createAdminClient } from "@/utils/supabase/admin";

// Files a report from the "Report" button. It goes through the website, not straight to Supabase like the rest of Tasks,
// because parents can't open Tasks and visitors aren't signed in.

const no = (error: string, status: number) => NextResponse.json({ error }, { status });

/** The page it's about, without anything secret: sign-in links and check-in passes carry codes in the address. */
function cleanPath(raw: string): string {
  let u: URL;
  try { u = new URL(raw, "http://x"); } catch { return ""; }
  if (u.host !== "x") return "";
  const p = u.pathname.slice(0, 200);
  if (/^\/portal\/here(\/|$)/.test(p)) return "/portal/here";
  if (!p.startsWith("/portal/") || /^\/portal\/(auth|login|signup|reset-password|forgot-password)(\/|$)/.test(p)) return p;
  for (const k of [...u.searchParams.keys()]) if (/code|token|secret|key|pass|email/i.test(k)) u.searchParams.delete(k);
  return p + u.search.slice(0, 200);
}

/** "Safari on iPhone", good enough to try the same thing. */
function device(ua: string): string {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /CrOS/.test(ua) ? "Chromebook" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac or iPad" : /Linux/.test(ua) ? "Linux" : "";
  const b = /Edg/.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  return b && os ? `${b} on ${os}` : b || os || "Unknown browser";
}

export async function POST(req: Request) {
  // Other websites can't post here through someone's browser.
  const origin = req.headers.get("origin");
  if (origin) { try { if (new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return no("Send this from the team's website.", 403); } catch { return no("Send this from the team's website.", 403); } }
  if (Number(req.headers.get("content-length") ?? 0) > 4_500_000) return no("Those pictures are too big. Remove one and try again.", 413);

  let fd: FormData;
  try { fd = await req.formData(); } catch { return no("That didn't come through. Try again.", 400); }
  const text = (k: string, max: number) => { const v = fd.get(k); return typeof v === "string" ? v.trim().slice(0, max) : ""; };
  // Honeypot: real people never see or fill this field.
  if (text("website", 200)) return NextResponse.json({ ok: true });

  const user = await getAuthUser();
  if (!user && fd.get("signed_in") === "1") return no("Your sign-in ran out. Sign in again in another tab, then press Send. What you typed is still here.", 401);
  if (!user && !(await publicReports())) return no("Sign in to send a report.", 401);
  const me = user ? await getMember() : null;
  if (user && !me) return no("Your account isn't set up yet. Email the team instead.", 403);

  const title = text("title", 160);
  if (!title) return no("Say what it's about.", 400);
  const kind = REPORT_KINDS.find((k) => k.key === text("kind", 20)) ?? REPORT_KINDS[0];
  const priority = REPORT_PRIORITIES.find((p) => p.key === text("priority", 20))?.key ?? "normal";
  const path = cleanPath(text("path", 500));
  const app = PORTAL_APPS.find((a) => a.key === text("app", 40))?.title ?? (path.startsWith("/portal") ? null : "Public website");
  const screen = /^\d{2,5} x \d{2,5}$/.test(text("screen", 20)) ? text("screen", 20) : "unknown size";

  const shots: Uint8Array[] = [];
  for (const f of fd.getAll("shot").slice(0, MAX_SHOTS)) {
    if (typeof f === "string") continue;
    if (f.size > SHOT_LIMIT) return no("One of the pictures is too big. Remove it and try again.", 413);
    const b = new Uint8Array(await f.arrayBuffer());
    // The form turns every picture into a JPEG first, so anything else didn't come from it.
    if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return no("One of the pictures can't be used. Remove it and try again.", 400);
    shots.push(b);
  }

  const contact = me ? "" : text("contact", 160);
  const body = [
    text("body", 5000),
    [
      `From: ${me ? `${me.full_name || me.username} (${roleLabel(me)})` : "a visitor who wasn't signed in"}`,
      contact && `Reach them at: ${contact}`,
      `Page: ${path || "unknown"}`,
      `Screen: ${screen}, ${device(req.headers.get("user-agent") ?? "")}`,
    ].filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n");

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || req.headers.get("x-real-ip") || "none";
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("rep_submit", {
    p: {
      uid: me?.id ?? "", ip: me ? "" : createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!).update(ip).digest("hex").slice(0, 32),
      title, body, priority, labels: [kind.tag, ...(app ? [app] : [])], path, link: path ? siteUrl() + path : "",
    },
  });
  if (error) {
    if (error.code === "PGRST202") return no("Reports aren't switched on yet. A Lead needs to run 0118_reports.sql.", 503);
    if (error.code === "P0001") return no(error.message, 429); // a message written for people, in rep_submit()
    console.error("[report]", error.message);
    return no("Couldn't send it. Try again in a minute.", 500);
  }

  const task = data as { id: string; n: number };
  const kept = await Promise.all(shots.map(async (b, i) => {
    const file = `tasks/${task.id}/${crypto.randomUUID()}.jpg`;
    const { error: e } = await put(admin, "tasks", file, b, "image/jpeg");
    if (e) { console.error("[report] picture:", e.message); return false; }
    const { error: e2 } = await admin.from("tsk_attachments").insert({ task_id: task.id, path: file, name: `Screenshot ${i + 1}.jpg`, mime: "image/jpeg", size: b.length, added_by: me?.id ?? null });
    if (e2) console.error("[report] picture:", e2.message);
    return !e2;
  }));
  after(() => sendTaskAlerts().catch((e) => console.error("[report] alerts failed", e)));
  return NextResponse.json({ ok: true, lost: kept.filter((k) => !k).length });
}
