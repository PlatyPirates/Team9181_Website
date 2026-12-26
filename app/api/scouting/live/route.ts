import { createClient } from "@supabase/supabase-js";
import { readNexus, type Live } from "@/lib/nexus";

// Everyone watching shares one answer: it's kept for 30 seconds here and at Vercel's edge, so a full stand of phones
// costs about two short calls a minute. It takes no input, so nobody can use our Nexus key for other events.
const KEEP = 30_000;
let last: { at: number; body: Promise<Live | null> } | null = null;

async function load(): Promise<Live | null> {
  const key = process.env.NEXUS_API_KEY;
  if (!key) return null;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await sb.rpc("sct_live_event");
  const ev = data as { id: string; key: string | null } | null;
  if (!ev?.key) return null;
  const r = await fetch(`https://frc.nexus/api/v1/event/${encodeURIComponent(ev.key)}`, { headers: { "Nexus-Api-Key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null; // This event isn't on Nexus.
  if (!r.ok) throw new Error(`Nexus answered ${r.status}`);
  return readNexus(await r.json(), ev.id);
}

export async function GET() {
  const now = Date.now();
  if (!last || now - last.at > KEEP) last = { at: now, body: load().catch((e) => { console.error("[scouting] Nexus:", e instanceof Error ? e.message : e); return null; }) };
  return Response.json(await last.body, { headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=30" } });
}
