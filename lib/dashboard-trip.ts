import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import type { Forecast } from "@/lib/dashboard";

// Weather and driving time for the dashboards' "Weather and drive" widget. Free services that need no key:
//   where an address is   US Census Geocoder, or Open-Meteo's place search when there's only a city
//   forecast              Open-Meteo (free for non-profits without ads, credit shown on the widget)
//   driving time          FOSSGIS's OSRM server on OpenStreetMap data (at most 1 request a second, credit shown on the widget)
// Only the address goes out: no names, and never a personal event's (dash_trip in 0098 leaves those out). Answers are kept in
// dash_places for everyone, so a place costs a handful of requests a day however many people look.

const FORECAST = 3 * 3600_000, AGAIN = 24 * 3600_000;
const STATES: Record<string, string> = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia" };

interface Place { q: string; lat: number | null; lon: number | null; city: string | null; tried_at: string | null; weather_at: string | null; drive_from: string | null }
interface Spot { lat: number; lon: number; city: string | null }

/** Null when the service has no answer. Throws when it's down, so that isn't kept as "no such place". */
async function get<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { headers: { "User-Agent": "portal-dashboard/1.0", Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  return (await r.json()) as T;
}

/** "..., Pasadena, TX 77505" gives ["Pasadena", "Texas"]. */
export function cityOf(address: string): [string, string] | null {
  const parts = address.replace(/,?\s*(usa|united states)\.?$/i, "").split(/[,\n]/).map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = parts[i]!.match(/^(.*?)\s*\b([A-Za-z]{2}|[A-Za-z]+(?: [A-Za-z]+)?)\.?(?:\s+\d{5}(?:-\d{4})?)?$/);
    const state = m && (STATES[m[2]!.toUpperCase()] ?? Object.values(STATES).find((s) => s.toLowerCase() === m[2]!.toLowerCase()));
    const city = m?.[1]?.trim() || parts[i - 1];
    if (state && city && !/\d/.test(city)) return [city, state];
  }
  return null;
}

async function locate(address: string): Promise<Spot | null> {
  if (/\d/.test(address)) {
    // The place's name in front of the street would throw the lookup off.
    const street = address.replace(/^[^,\d]*,\s*(?=\d)/, "");
    const r = await get<{ result?: { addressMatches?: { coordinates: { x: number; y: number } }[] } }>(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?${new URLSearchParams({ address: street, benchmark: "Public_AR_Current", format: "json" })}`).catch((e) => { console.error("[dashboard] address lookup:", e instanceof Error ? e.message : e); return null; });
    const c = r?.result?.addressMatches?.[0]?.coordinates;
    if (c) return { lat: c.y, lon: c.x, city: null };
  }
  const c = cityOf(address);
  if (!c) return null;
  const r = await get<{ results?: { latitude: number; longitude: number; name: string; admin1?: string }[] }>(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: c[0], count: "20", countryCode: "US", format: "json" })}`);
  const hit = r?.results?.find((x) => x.admin1 === c[1]);
  return hit ? { lat: hit.latitude, lon: hit.longitude, city: hit.name } : null;
}

async function forecast(p: Spot): Promise<Forecast | null> {
  const r = await get<{ daily?: Record<string, (number | string | null)[]> }>(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: p.lat.toFixed(3), longitude: p.lon.toFixed(3), daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max",
    temperature_unit: "fahrenheit", wind_speed_unit: "mph", timezone: "America/Chicago", forecast_days: "16" })}`);
  const d = r?.daily;
  if (!d?.time) return null;
  const n = (k: string, i: number) => { const v = d[k]?.[i]; return typeof v === "number" ? v : null; };
  return { days: d.time.flatMap((t, i) => { const hi = n("temperature_2m_max", i), lo = n("temperature_2m_min", i); return hi === null || lo === null ? [] : [{ d: String(t), code: n("weather_code", i) ?? 3, hi, lo, rain: n("precipitation_probability_max", i), wind: n("wind_speed_10m_max", i) }]; }) };
}

async function drive(a: Spot, b: Spot): Promise<{ secs: number; meters: number } | null> {
  const r = await get<{ code: string; routes?: { duration: number; distance: number }[] }>(`https://routing.openstreetmap.de/routed-car/route/v1/driving/${[a, b].map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(";")}?overview=false`);
  const x = r?.routes?.[0];
  return x ? { secs: Math.round(x.duration), meters: Math.round(x.distance) } : null;
}

type Db = ReturnType<typeof createAdminClient>;
/** Where a place is, from what's kept or looked up now. Null while someone else is looking it up. */
async function place(db: Db, q: string): Promise<{ row: Place; spot: Spot | null } | null> {
  const { data, error } = await db.rpc("dash_place_claim", { p_q: q });
  if (error) throw new Error(error.message);
  const row = data as Place | null;
  if (!row?.q) return null;
  if (row.lat !== null && row.lon !== null) return { row, spot: { lat: row.lat, lon: row.lon, city: row.city } };
  if (row.tried_at && Date.now() - Date.parse(row.tried_at) < AGAIN) return { row, spot: null };
  const spot = await locate(q);
  await db.from("dash_places").update({ lat: spot?.lat ?? null, lon: spot?.lon ?? null, city: spot?.city ?? null, tried_at: new Date().toISOString() }).eq("q", q);
  return { row, spot };
}

export async function lookUpTrip(q: string, shop: string | null): Promise<void> {
  const db = createAdminClient(), to = await place(db, q);
  if (!to) return;
  try {
    if (!to.spot) return;
    const spot = to.spot, from = shop?.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 300);
    const jobs: Promise<unknown>[] = [];
    if (!to.row.weather_at || Date.now() - Date.parse(to.row.weather_at) > FORECAST) {
      jobs.push(forecast(spot).then((weather) => (weather ? db.from("dash_places").update({ weather, weather_at: new Date().toISOString() }).eq("q", q) : null)));
    }
    if (from && from !== q && to.row.drive_from !== from) {
      jobs.push((async () => {
        const start = await place(db, from);
        await db.from("dash_places").update({ busy_at: null }).eq("q", from);
        // With no such shop address there's no drive, and that's worth remembering too.
        if (start) await db.from("dash_places").update({ drive: start.spot ? await drive(start.spot, spot) : null, drive_from: from }).eq("q", q);
      })());
    }
    for (const r of await Promise.allSettled(jobs)) if (r.status === "rejected") console.error("[dashboard] trip:", r.reason instanceof Error ? r.reason.message : r.reason);
  } finally {
    await db.from("dash_places").update({ busy_at: null }).eq("q", q);
  }
}
