// An event's teams, schedule, scores and rankings from The Blue Alliance, FIRST's own service as the backup, and
// expected points from Statbotics. Runs on the server only, because the keys must stay there: app/api/scouting/official.
import type { Scores } from "@/lib/scouting";
import type { OfficialTeam } from "@/lib/scouting-metrics";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const cut = (n: number | null) => (n === null ? undefined : Math.round(n * 100) / 100);
const teamNo = (v: unknown) => Number(String(v ?? "").replace(/^frc/, "").match(/^\d+/)?.[0] ?? 0);

export type TeamRow = [team: number, name: string | null, place: string | null, photo: string | null, logo: string | null];
export type MatchRow = [key: string, teams: number[], time: string | null, score: Scores | null, parts: { red: Obj; blue: Obj } | null];
export interface Claim { id: string; code: string; year: number; tags: Record<string, string>; teams: Record<string, OfficialTeam>; names: number; matches: { k: string; t: string | null; s: boolean }[] }
export interface Found { teams: TeamRow[]; matches: MatchRow[]; stats: Record<string, OfficialTeam>; tags: Record<string, string>; /** The match that started last, and when. */ clock?: { k: string; at: number } | null; source: string | null; error: string | null }

const TIMEOUT = 9000;
/** A finals match n is kept as playoff 13 + n (see lib/scouting.ts). */
const BRACKET = 13;
const place = (...v: unknown[]) => v.map(text).filter(Boolean).join(", ") || null;

/** "Sat 3/7 - 10:36 AM", as FIRST writes it, in the event's own time zone. */
export function timeLabel(at: Date, zone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.month}/${p.day} - ${p.hour}:${p.minute} ${p.dayPeriod}`;
}

// ---------------------------------------------------------------- The Blue Alliance
class NotThere extends Error {}

async function blueAlliance(c: Claim, key: string): Promise<Omit<Found, "source" | "error">> {
  const event = /^\d{4}/.test(c.code) ? c.code.toLowerCase() : `${c.year}${c.code.toLowerCase()}`;
  const tags = { ...c.tags };
  // undefined: nothing new since last time.
  const ask = async (what: string): Promise<unknown> => {
    const tag = `${event}${what}`;
    const r = await fetch(`https://www.thebluealliance.com/api/v3/event/${encodeURIComponent(event)}${what}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT), headers: { "X-TBA-Auth-Key": key, ...(c.tags[tag] ? { "If-None-Match": c.tags[tag] } : {}) } });
    if (r.status === 304) return undefined;
    if (r.status === 401) throw new Error("The Blue Alliance didn't accept the key. Check TBA_AUTH_KEY.");
    if (r.status === 404) throw new NotThere("The Blue Alliance doesn't know this event code.");
    if (!r.ok) throw new Error(`The Blue Alliance answered ${r.status}.`);
    const etag = r.headers.get("etag");
    const body: unknown = await r.json();
    if (etag) tags[tag] = etag;
    return body;
  };
  const extra = (what: string) => ask(what).catch(() => undefined);
  const [info, teams, matches, ranks, oprs, media] = await Promise.all([ask("/simple"), ask("/teams/simple"), ask("/matches"), extra("/rankings"), extra("/oprs"), extra("/team_media")]);

  if (info !== undefined) tags.zone = text(obj(info).timezone) ?? tags.zone ?? "America/Chicago";
  const zone = tags.zone ?? "America/Chicago";
  const rows = new Map<number, TeamRow>();
  for (const t of list(teams)) { const n = teamNo(t.team_number ?? t.key); if (n) rows.set(n, [n, text(t.nickname), place(t.city, t.state_prov, t.country), null, null]); }
  for (const m of list(media)) {
    for (const k of Array.isArray(m.team_keys) ? m.team_keys : []) {
      const n = teamNo(k), row = rows.get(n) ?? ([n, null, null, null, null] as TeamRow);
      if (!n) continue;
      const pic = text(obj(m.details).base64Image);
      if (m.type === "avatar" && pic) row[4] = `data:image/png;base64,${pic}`;
      else if (m.type === "imgur" && (m.preferred || !row[3])) row[3] = text(m.direct_url)?.startsWith("https://") ? text(m.direct_url) : row[3];
      rows.set(n, row);
    }
  }
  const stats: Record<string, OfficialTeam> = structuredClone(c.teams);
  const put = (n: number, v: Partial<OfficialTeam>) => { if (n) stats[n] = { ...stats[n], ...v }; };
  const names = list(obj(ranks).sort_order_info).map((x) => text(x.name)?.toLowerCase() ?? "");
  const at = Math.max(0, names.findIndex((n) => n.startsWith("ranking")));
  for (const r of list(obj(ranks).rankings)) {
    const w = obj(r.record), sorts = Array.isArray(r.sort_orders) ? r.sort_orders : [];
    put(teamNo(r.team_key), { rank: num(r.rank) ?? undefined, rp: cut(num(sorts[at])), record: num(w.wins) === null ? undefined : [num(w.wins) ?? 0, num(w.losses) ?? 0, num(w.ties) ?? 0] });
  }
  for (const [k, v] of Object.entries(obj(obj(oprs).oprs))) put(teamNo(k), { opr: cut(num(v)) });
  return { teams: [...rows.values()], matches: tbaMatches(matches, zone), stats, tags, clock: lastStart(matches) };
}

const matchOf = (m: Obj) => { const level = text(m.comp_level), n = num(m.match_number) ?? 0; return level === "qm" ? `q${n}` : level === "sf" ? `e${num(m.set_number) ?? 0}` : level === "f" ? `e${BRACKET + n}` : null; };
export function lastStart(raw: unknown): { k: string; at: number } | null {
  return list(raw).reduce<{ k: string; at: number } | null>((best, m) => { const k = matchOf(m), at = (num(m.actual_time) ?? 0) * 1000; return k && at > (best?.at ?? 0) ? { k, at } : best; }, null);
}

export function tbaMatches(raw: unknown, zone: string): MatchRow[] {
  const out = new Map<string, MatchRow>();
  // In the bracket every match is its own "set", and the match number only counts replays of a tie: the last one is kept.
  for (const m of list(raw).sort((a, b) => (num(a.match_number) ?? 0) - (num(b.match_number) ?? 0))) {
    const key = matchOf(m);
    const red = obj(obj(m.alliances).red), blue = obj(obj(m.alliances).blue);
    const six = [red, blue].flatMap((a) => (Array.isArray(a.team_keys) ? a.team_keys.slice(0, 3) : []).map(teamNo));
    if (!key || six.length !== 6 || six.some((t) => !t)) continue;
    const [r, b] = [num(red.score) ?? -1, num(blue.score) ?? -1], parts = obj(m.score_breakdown), when = num(m.time);
    out.set(key, [key, six, when ? timeLabel(new Date(when * 1000), zone) : null, r >= 0 && b >= 0 ? [r, b] : null, parts.red && parts.blue && r >= 0 ? { red: obj(parts.red), blue: obj(parts.blue) } : null]);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- FIRST
async function first(c: Claim, login: string): Promise<Omit<Found, "source" | "error">> {
  const code = c.code.replace(/^\d{4}/, "").toUpperCase();
  const ask = async (what: string): Promise<Obj> => {
    const r = await fetch(`https://frc-api.firstinspires.org/v3.0/${c.year}/${what}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT), headers: { Authorization: `Basic ${Buffer.from(login).toString("base64")}`, Accept: "application/json" } });
    if (r.status === 401) throw new Error("FIRST didn't accept the username and token. Check FRC_API_USERNAME and FRC_API_TOKEN.");
    if (!r.ok) throw new NotThere(`FIRST answered ${r.status} for this event code.`);
    return obj(await r.json());
  };
  const none = () => ({}) as Obj;
  const [teams, quals, playoffs, qr, pr, ranks] = await Promise.all([
    ask(`teams?eventCode=${encodeURIComponent(code)}`), ask(`schedule/${encodeURIComponent(code)}?tournamentLevel=Qualification`), ask(`schedule/${encodeURIComponent(code)}?tournamentLevel=Playoff`).catch(none),
    ask(`matches/${encodeURIComponent(code)}?tournamentLevel=Qualification`).catch(none), ask(`matches/${encodeURIComponent(code)}?tournamentLevel=Playoff`).catch(none), ask(`rankings/${encodeURIComponent(code)}`).catch(none)]);
  const matches = new Map<string, MatchRow>();
  for (const [rows, kind] of [[quals.Schedule, "q"], [playoffs.Schedule, "e"], [qr.Matches, "q"], [pr.Matches, "e"]] as const) {
    for (const m of list(rows)) {
      const n = num(m.matchNumber), at = new Map(list(m.teams).map((t) => [text(t.station)?.toLowerCase(), teamNo(t.teamNumber)]));
      const six = ["red1", "red2", "red3", "blue1", "blue2", "blue3"].map((s) => at.get(s) ?? 0);
      if (!n || six.some((t) => !t)) continue;
      const key = `${kind}${n}`, r = num(m.scoreRedFinal), b = num(m.scoreBlueFinal), had = matches.get(key);
      // FIRST gives the event's local time, with no zone.
      const when = text(m.startTime)?.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/)?.[0];
      matches.set(key, [key, six, when ? timeLabel(new Date(`${when}:00Z`), "UTC") : had?.[2] ?? null, r !== null && b !== null ? [r, b] : null, null]);
    }
  }
  const stats: Record<string, OfficialTeam> = structuredClone(c.teams);
  for (const r of list(ranks.Rankings)) {
    const n = teamNo(r.teamNumber);
    if (n) stats[n] = { ...stats[n], rank: num(r.rank) ?? undefined, rp: cut(num(r.sortOrder1)), record: [num(r.wins) ?? 0, num(r.losses) ?? 0, num(r.ties) ?? 0] };
  }
  return { teams: list(teams.teams).flatMap((t): TeamRow[] => { const n = teamNo(t.teamNumber); return n ? [[n, text(t.nameShort), place(t.city, t.stateProv, t.country), null, null]] : []; }), matches: [...matches.values()], stats, tags: c.tags };
}

// ---------------------------------------------------------------- Statbotics
/** Some versions give a plain number, others { mean, sd }. */
const mean = (v: unknown) => num(v) ?? num(obj(v).mean);
async function statbotics(c: Claim): Promise<Record<string, Partial<OfficialTeam>>> {
  const event = /^\d{4}/.test(c.code) ? c.code.toLowerCase() : `${c.year}${c.code.toLowerCase()}`;
  const r = await fetch(`https://api.statbotics.io/v3/team_events?event=${encodeURIComponent(event)}&limit=200`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT) });
  if (!r.ok) return {};
  return Object.fromEntries(list(await r.json()).flatMap((t) => {
    const epa = obj(t.epa), by = obj(epa.breakdown), total = mean(epa.total_points) ?? mean(by.total_points), n = teamNo(t.team);
    return n && total !== null ? [[n, { epa: cut(total), epaAuto: cut(mean(by.auto_points)) }]] : [];
  }));
}

// ---------------------------------------------------------------- one event, by its code
export interface EventInfo { code: string; name: string; starts: string | null; ends: string | null }
/** The event's name and dates. "2026TXCLE" asks for that season; without a year it's the newest season that has the code. */
export async function lookUp(typed: string, env: { tba?: string; first?: string }, now = new Date()): Promise<EventInfo | null> {
  const [, y, code] = typed.trim().toUpperCase().match(/^(\d{4})?([A-Z][A-Z0-9]{1,11})$/) ?? [];
  if (!code) return null;
  if (!env.tba && !env.first) throw new Error("There's no key for The Blue Alliance yet (TBA_AUTH_KEY).");
  // From September on, people mean the season that starts in January.
  const this_ = now.getFullYear() + (now.getMonth() >= 8 ? 1 : 0), date = (v: unknown) => text(v)?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
  let down = false;
  for (const year of y ? [Number(y)] : [this_, this_ - 1]) {
    if (env.tba) {
      const r = await fetch(`https://www.thebluealliance.com/api/v3/event/${year}${code.toLowerCase()}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT), headers: { "X-TBA-Auth-Key": env.tba } }).catch(() => null);
      if (r?.status === 401) throw new Error("The Blue Alliance didn't accept the key. Check TBA_AUTH_KEY.");
      const e = r?.ok ? obj(await r.json().catch(() => null)) : {}, name = text(e.short_name) ?? text(e.name);
      if (name) return { code, name, starts: date(e.start_date), ends: date(e.end_date) };
      if (!r || (!r.ok && r.status !== 404)) down = true;
    }
    if (env.first) {
      const r = await fetch(`https://frc-api.firstinspires.org/v3.0/${year}/events?eventCode=${encodeURIComponent(code)}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT), headers: { Authorization: `Basic ${Buffer.from(env.first).toString("base64")}`, Accept: "application/json" } }).catch(() => null);
      const e = r?.ok ? list(obj(await r.json().catch(() => null)).Events)[0] : undefined, name = text(e?.name);
      if (e && name) return { code, name, starts: date(e.dateStart), ends: date(e.dateEnd) };
    }
  }
  if (down) throw new Error("The Blue Alliance didn't answer. Try again in a minute.");
  return null;
}

// ---------------------------------------------------------------- all of it
/** A match that should have finished by now, going by the schedule, and has no score. */
const overdue = (c: Claim, got: MatchRow[], now: number) => {
  const scored = new Set([...c.matches.filter((m) => m.s).map((m) => m.k), ...got.filter((m) => m[3]).map((m) => m[0])]);
  const times = new Map([...c.matches.map((m) => [m.k, m.t] as const), ...got.map((m) => [m[0], m[2]] as const)]);
  return [...times].some(([k, t]) => {
    const m = k[0] !== "p" && !scored.has(k) && t?.match(/(\d{1,2})\/(\d{1,2}) - (\d{1,2}):(\d{2}) ([AP])M/);
    // The time zone doesn't matter much here: a few hours late is still in time for a backup.
    return m && Date.UTC(c.year, Number(m[1]) - 1, Number(m[2]), (Number(m[3]) % 12) + (m[5] === "P" ? 12 : 0) + 6, Number(m[4])) < now - 30 * 60_000;
  });
};

export async function findOfficial(c: Claim, env: { tba?: string; first?: string }, now = Date.now()): Promise<Found> {
  const empty = { teams: [], matches: [], stats: c.teams, tags: c.tags };
  const why = (e: unknown) => (e instanceof Error && !/abort|timeout|fetch/i.test(`${e.name} ${e.message}`) ? e.message : "The site didn't answer. It will be tried again.");
  const [main, epa] = await Promise.all([
    env.tba ? blueAlliance(c, env.tba).then((d) => ({ d, error: null }), (e) => ({ d: null, error: why(e) })) : { d: null, error: "There's no key for The Blue Alliance yet (TBA_AUTH_KEY)." },
    statbotics(c).catch(() => ({}) as Record<string, Partial<OfficialTeam>>)]);
  let found: Found = main.d ? { ...main.d, source: "The Blue Alliance", error: null } : { ...empty, source: null, error: main.error };
  const has = c.matches.length > 0 || found.matches.length > 0;
  if (env.first && (!main.d || !has || overdue(c, found.matches, now))) {
    try {
      const b = await first(c, env.first);
      // The Blue Alliance's row wins where it has a score; FIRST fills in the rest.
      const mine = new Map(found.matches.map((m) => [m[0], m]));
      const matches = [...mine.values(), ...b.matches.filter((m) => !mine.has(m[0]))].map((m) => (m[3] ? m : b.matches.find((x) => x[0] === m[0] && x[3]) ?? m));
      found = { teams: found.teams.length ? found.teams : b.teams, matches, stats: main.d ? found.stats : b.stats, tags: found.tags, clock: found.clock, source: main.d ? "The Blue Alliance and FIRST" : "FIRST", error: null };
    } catch (e) { if (!main.d) found.error = `${main.error} ${why(e)}`; }
  }
  const stats = { ...found.stats };
  for (const [n, v] of Object.entries(epa)) stats[n] = { ...stats[n], ...v };
  return { ...found, stats };
}
