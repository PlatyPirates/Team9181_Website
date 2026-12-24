import { createHmac, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/utils/supabase/admin";

// GitHub calls this on every push (Settings > Webhooks, see TASKS-SETUP.md). A commit message that names a task,
// like "Fix odometry TSK-142", puts a link to the commit on that task.

interface Commit { id?: string; message?: string; url?: string; timestamp?: string; author?: { name?: string; username?: string } }

export async function POST(req: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return new Response("GITHUB_WEBHOOK_SECRET isn't set", { status: 503 });
  const body = await req.text();
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const got = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new Response("Bad signature", { status: 401 });
  if (req.headers.get("x-github-event") !== "push") return Response.json({ linked: 0 });

  let push: { commits?: Commit[]; repository?: { full_name?: string } };
  try { push = JSON.parse(body); } catch { return new Response("Send it as application/json", { status: 400 }); }
  const admin = createAdminClient();
  let linked = 0;
  for (const c of push.commits ?? []) {
    const numbers = [...new Set([...(c.message ?? "").matchAll(/\btsk-(\d{1,9})\b/gi)].map((m) => Number(m[1])))].slice(0, 20);
    if (!numbers.length || !c.id || !c.url?.startsWith("https://github.com/")) continue;
    const { data, error } = await admin.rpc("tsk_commit", {
      p_numbers: numbers, p_sha: c.id, p_url: c.url, p_repo: push.repository?.full_name ?? "GitHub",
      p_author: c.author?.name ?? c.author?.username ?? "", p_message: c.message ?? "", p_at: c.timestamp ?? null,
    });
    if (error) { console.error("[tasks] commit link failed", error.message); return new Response("Couldn't save", { status: 500 }); }
    linked += data as number;
  }
  return Response.json({ linked });
}
