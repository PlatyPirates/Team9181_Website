import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import { findOfficial, type Claim } from "@/lib/event-data";

// Fills in the event from The Blue Alliance, FIRST and Statbotics. There's no scheduled job: open pages call GET during
// the event, Vercel's edge and the check below absorb nearly all of them, and the database lets one through every 2 minutes.
const env = () => ({ tba: process.env.TBA_AUTH_KEY, first: process.env.FRC_API_USERNAME && process.env.FRC_API_TOKEN ? `${process.env.FRC_API_USERNAME}:${process.env.FRC_API_TOKEN}` : undefined });

async function run(event: string | null): Promise<{ error: string | null; source?: string | null; teams?: number; matches?: number; wait?: boolean }> {
  const db = createAdminClient();
  const { data, error } = await db.rpc("sct_official_claim", { p_event: event });
  if (error) throw new Error(error.message);
  const c = data as Claim | null;
  if (!c) return { error: null, wait: true };
  // Someone who asks for it gets everything again, in case something here was deleted since.
  const f = await findOfficial(event ? { ...c, tags: {}, teams: {} } : c, env());
  const { error: bad } = await db.rpc("sct_official_save", { p_event: c.id, p: { teams: f.teams, matches: f.matches, stats: f.stats, tags: f.tags, source: f.source, error: f.error } });
  if (bad) throw new Error(bad.message);
  return { error: f.error, source: f.source, teams: f.teams.length, matches: f.matches.length };
}

let last = 0;
/** Takes no input and says nothing back, so it's safe for anyone to call. */
export async function GET() {
  if (Date.now() - last > 60_000) {
    last = Date.now();
    await run(null).catch((e) => console.error("[scouting] official data:", e instanceof Error ? e.message : e));
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "public, max-age=0, s-maxage=120, stale-while-revalidate=60" } });
}

/** "Get it now" on Admin > Events. */
export async function POST(req: Request) {
  const { data: allowed } = await (await createClient()).rpc("sct_can", { want: "manage_event" });
  if (!allowed) return Response.json({ error: "You don't have permission to do that." }, { status: 403 });
  const { event } = (await req.json().catch(() => ({}))) as { event?: string };
  if (!event || !/^[0-9a-f-]{36}$/i.test(event)) return Response.json({ error: "Pick an event first." }, { status: 400 });
  try {
    const r = await run(event);
    return Response.json(r.wait ? { error: "This event needs an event code, or it was just checked. Wait 15 seconds and try again." } : r);
  } catch (e) {
    console.error("[scouting] official data:", e instanceof Error ? e.message : e);
    return Response.json({ error: "Something went wrong on our side. Try again in a minute." }, { status: 500 });
  }
}
