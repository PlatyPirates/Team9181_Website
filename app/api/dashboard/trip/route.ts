import { getMember } from "@/lib/auth";
import { lookUpTrip } from "@/lib/dashboard-trip";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import type { TripData, TvLoaded } from "@/lib/dashboard";

/**
 * Brings a trip's weather and drive up to date. The database says which event this person (or paired TV) may see and whether
 * anything is old, so nobody can use this to look up places of their own.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { key?: unknown; token?: unknown } | null, key = body?.key;
  if (typeof key !== "string" || !/^trip\|(next|[0-9a-f-]{36}\|[0-9T:.+Z-]{0,40})$/.test(key)) return new Response(null, { status: 400 });
  const read = async (): Promise<TripData | null> => {
    if (typeof body?.token === "string") {
      const { data } = await createAdminClient().rpc("dash_tv", { p_token: body.token, p_keys: [key] });
      return ((data as TvLoaded | null)?.data?.[key] as TripData) ?? null;
    }
    const me = await getMember();
    if (!me || me.status !== "active") return null;
    const { data } = await (await createClient()).rpc("dash_data", { p_keys: [key] });
    return ((data as Record<string, unknown> | null)?.[key] as TripData) ?? null;
  };
  const trip = await read();
  if (!trip) return new Response(null, { status: 401 });
  if (trip.stale && trip.q) await lookUpTrip(trip.q, trip.from ?? null).catch((e) => console.error("[dashboard] trip", e instanceof Error ? e.message : e));
  return new Response(null, { status: 204 });
}
