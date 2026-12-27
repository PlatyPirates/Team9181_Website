import { after } from "next/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { readNexus, type Live } from "@/lib/nexus";
import { sendDashboardAlerts } from "@/lib/dashboard-notify";
import { createAdminClient } from "@/utils/supabase/admin";

// Live queue times. Everyone watching shares one answer: it's kept for 30 seconds here and at Vercel's edge, and in the
// database for both copies of the site, so a full stand of phones costs about two short calls to Nexus a minute.
// GET takes no input, so nobody can use our Nexus key for other events.
const KEEP = 30_000;
/** While Nexus sends us its changes, asking is only the backup. */
const KEEP_PUSHED = 120_000, PUSHING = 20 * 60_000;
/** If Nexus doesn't answer, what we have is good for this long. */
const OLD = 10 * 60_000;
let last: { at: number; body: Promise<Live | null> } | null = null;

interface Current { id: string; key: string | null; live?: Live | null; got?: number | null; pushed?: number | null }
type Db = ReturnType<typeof createAdminClient>;

async function current(db: Db): Promise<Current | null> {
  const { data, error } = await db.rpc("sct_live_event");
  if (error) throw new Error(error.message);
  return data as Current | null;
}

/** Null when the event isn't on Nexus. */
async function ask(db: Db, ev: Current & { key: string }, key: string, pushed: boolean): Promise<Live | null> {
  const r = await fetch(`https://frc.nexus/api/v1/event/${encodeURIComponent(ev.key)}`, { headers: { "Nexus-Api-Key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Nexus answered ${r.status}`);
  const live = readNexus(await r.json(), ev.id);
  await save(db, ev, live, pushed);
  return live;
}

async function save(db: Db, ev: Current, live: Live, pushed: boolean) {
  const { error } = await db.rpc("sct_live_save", { p_event: ev.id, p_key: ev.key, p_live: live, p_pushed: pushed });
  if (error) console.error("[scouting] saving Nexus's answer:", error.message);
  // Saving it may have queued "go to the queue" for the phones of people who asked for that (dash_live_call in 0098).
  else if (live.ours.some((m) => m.state === "queue" || m.state === "deck")) after(() => sendDashboardAlerts().catch((e) => console.error("[dashboard] match call failed", e)));
}

async function load(): Promise<Live | null> {
  const db = createAdminClient(), ev = await current(db);
  if (!ev?.key) return null;
  const now = Date.now(), age = ev.live && ev.got ? now - ev.got : Infinity;
  if (ev.live && age < (ev.pushed && now - ev.pushed < PUSHING ? KEEP_PUSHED : KEEP - 5000)) return ev.live;
  const key = process.env.NEXUS_API_KEY;
  try {
    if (key) return await ask(db, { ...ev, key: ev.key }, key, false);
  } catch (e) {
    if (age >= OLD) throw e;
    console.error("[scouting] Nexus:", e instanceof Error ? e.message : e);
  }
  return age < OLD ? ev.live ?? null : null;
}

export async function GET() {
  const now = Date.now();
  if (!last || now - last.at > KEEP) last = { at: now, body: load().catch((e) => { console.error("[scouting] Nexus:", e instanceof Error ? e.message : e); return null; }) };
  return Response.json(await last.body, { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=30" } });
}

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/**
 * Nexus calls this when something changes (a webhook made at https://frc.nexus/api). A webhook for an event sends
 * everything; one for our team sends only the match that changed, so then we ask for the rest.
 */
export async function POST(req: Request) {
  const tokens = (process.env.NEXUS_WEBHOOK_TOKEN ?? "").split(",").map((t) => t.trim()).filter(Boolean), sent = req.headers.get("Nexus-Token") ?? "";
  if (!tokens.some((t) => same(t, sent))) return new Response("Wrong token", { status: 401 });
  const body = (await req.json().catch(() => null)) as { eventKey?: unknown; matches?: unknown } | null;
  if (typeof body?.eventKey !== "string") return new Response("Not a Nexus update", { status: 400 });
  try {
    const db = createAdminClient(), ev = await current(db);
    // Another event than our current one is fine, there's just nothing to do.
    if (!ev?.key || body.eventKey.toLowerCase() !== ev.key) return new Response("Not our current event");
    if (Array.isArray(body.matches) && body.matches.length) await save(db, ev, readNexus(body, ev.id), true);
    else if (process.env.NEXUS_API_KEY) await ask(db, { ...ev, key: ev.key }, process.env.NEXUS_API_KEY, true);
    last = null;
    return new Response("OK");
  } catch (e) {
    console.error("[scouting] Nexus webhook:", e instanceof Error ? e.message : e);
    return new Response("Couldn't save it", { status: 500 });
  }
}
