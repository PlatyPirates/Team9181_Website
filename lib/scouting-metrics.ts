// The sums behind the dashboard, match plans and picklist. Works the same in the portal and in the offline app.
import { allQuestions, matchSort, otherSide, STATIONS, type ActivityValue, type Answers, type Pack, type Pt, type Question, type Scores } from "./scouting";
import { teamStats, type StatEntry, type TeamStats } from "./scouting-stats";

export interface OfficialTeam { rank?: number; /** Ranking points a match. */ rp?: number; record?: [won: number, lost: number, tied: number]; opr?: number; epa?: number; epaAuto?: number }
export interface SEntry extends StatEntry { id: string; pack: string | null; packv: number | null; at: string }
type Parts = Record<string, unknown>;
export interface SMatch { key: string; teams: number[]; time: string | null; score: Scores | null; /** Typed in by us. */ typed: Scores | null; parts: { red: Parts; blue: Parts } | null }
export interface Doc<T> { data: T | null; version: number; by?: string | null }
export interface Strategy {
  event: { id: string; name: string; code: string | null; starts: string | null; useOfficial: boolean };
  entries: SEntry[];
  packs: Record<string, Pack>;
  /** What the event uses now, with the field picture. */
  pack: Pack | null;
  teams: { team: number; name: string | null; logo: string | null }[];
  matches: SMatch[];
  official: { teams: Record<string, OfficialTeam>; source: string | null; error: string | null; at: string | null } | null;
  plans: Record<string, Doc<PlanData>>;
  /** Null for people who can't see the picklist. */
  picks: Doc<PickData> | null;
}

// ---------------------------------------------------------------- plans and picklist, as saved
export const BOARDS = [["auto", "Auto"], ["teleop", "Teleop"], ["end", "Endgame"], ["defense", "Defense"]] as const;
export type BoardKey = (typeof BOARDS)[number][0];
export interface Mark { k: "pen" | "arrow" | "text"; c: string; /** x, y pairs. */ p: number[]; t?: string }
export interface PlanData { boards: Partial<Record<BoardKey, { robots: Record<string, Pt>; marks: Mark[] }>>; /** Which auto to show for a robot: a match key, or "none". */ autos: Record<string, string>; notes: string; went?: "yes" | "partly" | "no"; after?: string }
export const emptyPlan = (): PlanData => ({ boards: {}, autos: {}, notes: "" });

export const WEIGHTS = [["teleop", "Teleop scoring"], ["auto", "Auto points"], ["climb", "Climb"], ["reliable", "Reliability"], ["defense", "Defense"], ["epa", "Expected points (EPA)"]] as const;
export type WeightKey = (typeof WEIGHTS)[number][0];
export interface PickData { weights: Record<WeightKey, number>; /** The final order. Teams not in it follow by fit. */ order: number[]; no: Record<string, string>; /** Team → picked by alliance (0: just gone). */ taken: Record<string, number>; live?: boolean }
export const emptyPicks = (): PickData => ({ weights: { teleop: 80, auto: 60, climb: 55, reliable: 70, defense: 25, epa: 40 }, order: [], no: {}, taken: {} });

// ---------------------------------------------------------------- one robot in one match
export interface RobotMatch {
  key: string; team: number; station: string; auto: number; teleop: number; end: number; total: number;
  /** Counted points, which official scores can correct, apart from climbs and other yes/no points. */
  counted: { auto: number; rest: number };
  climb: number; tried: boolean; level: string | null;
  trouble: string[]; absent: boolean;
  /** Points by question. */
  by: Record<string, number>;
  made: number; missed: number; time: Record<string, number>; vs: Record<string, number>; defending: number; fouls: number;
  scouts: { id: string; name: string; total: number }[];
}
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
export const spread = (l: number[]) => { const m = mean(l); return l.length > 1 ? Math.sqrt(sum(l.map((x) => (x - m) ** 2)) / (l.length - 1)) : 0; };
export const costOf = (q: Question) => q.costs ?? (q.type === "counter" && /foul|penalt/i.test(q.label) ? (/major|tech/i.test(q.label) ? 15 : 5) : 0);
const isMiss = (q: Question) => q.type === "counter" && !q.points && /miss/i.test(q.label);
const worth = (q: Question, a: Answers): number => {
  const v = a[q.id];
  if (v === undefined) return 0;
  if (q.type === "counter" || q.type === "number") return Number(v) * (q.points ?? 0);
  if (q.type === "yesno") return v ? q.points ?? 0 : 0;
  if (q.type === "one") return q.options?.find((o) => o.id === v)?.points ?? 0;
  return q.type === "many" ? sum((v as string[]).map((id) => q.options?.find((o) => o.id === id)?.points ?? 0)) : 0;
};

function one(e: SEntry, pack: Pack) {
  const a = e.data as Answers;
  const r = { auto: 0, teleop: 0, end: 0, cAuto: 0, cRest: 0, climb: 0, tried: false, level: null as string | null, trouble: [] as string[], absent: false, by: {} as Record<string, number>, made: 0, missed: 0, time: {} as Record<string, number>, vs: {} as Record<string, number>, defending: 0, fouls: 0 };
  for (const step of ["start", "auto", "teleop", "end", "notes"] as const) {
    for (const q of pack.match[step]) {
      const v = a[q.id], n = worth(q, a);
      if (step === "auto" || step === "teleop" || step === "end") {
        r[step] += n;
        if (n) r.by[q.id] = n;
        if (q.type === "counter" || q.type === "number") { if (step === "auto") r.cAuto += n; else r.cRest += n; }
        if (q.type === "counter" && q.points) r.made += Number(v ?? 0);
        if (isMiss(q)) r.missed += Number(v ?? 0);
        if (step === "end" && q.type === "one" && q.options?.some((o) => o.points)) {
          const o = q.options.find((x) => x.id === v);
          if (o?.points) { r.climb += o.points; r.level = o.label; }
          r.tried ||= !!o && (!!o.points || /fail/i.test(o.label));
        }
      }
      r.fouls += costOf(q) * Number(q.type === "counter" ? v ?? 0 : 0);
      if (q.alert && q.type === "yesno" && v) { r.trouble.push(q.label); if (step === "start") r.absent = true; }
      if (q.type === "activity" && v) {
        const x = v as ActivityValue;
        for (const o of q.options ?? []) if (x.t[o.id]) { r.time[o.label] = (r.time[o.label] ?? 0) + x.t[o.id]!; if (o.defends) r.defending += x.t[o.id]!; }
        for (const [t, s] of Object.entries(x.vs)) r.vs[t] = (r.vs[t] ?? 0) + s;
      }
    }
  }
  return r;
}
const blend = (l: Record<string, number>[]) => Object.fromEntries([...new Set(l.flatMap((x) => Object.keys(x)))].map((k) => [k, mean(l.map((x) => x[k] ?? 0))]));

// ---------------------------------------------------------------- the official score, by part
export interface OfficialSide { auto: number | null; /** Teleop and endgame together. */ rest: number | null; end: number | null; foul: number; /** Without the other alliance's fouls. */ own: number; bonus: Record<string, boolean> }
const numAt = (p: Parts, ...names: (string | undefined)[]) => { for (const n of names) if (n && typeof p[n] === "number") return p[n]; return null; };
const BONUS = /(achieved|rankingpoint|bonus(rp|achieved)?)$/i;
export const bonusName = (k: string) => { const s = k.replace(BONUS, "").replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase().trim(); return s ? s[0]!.toUpperCase() + s.slice(1) : k; };

export function officialSide(m: SMatch, red: boolean, pack: Pack | null): OfficialSide | null {
  const s = m.score ?? m.typed;
  if (!s) return null;
  const score = red ? s[0] : s[1], p = (m.score && m.parts && (red ? m.parts.red : m.parts.blue)) || {}, o = pack?.official;
  const auto = numAt(p, o?.auto, "totalAutoPoints", "autoPoints"), tele = numAt(p, o?.teleop, "totalTeleopPoints", "teleopPoints"), foul = numAt(p, "foulPoints") ?? 0;
  const end = numAt(p, o?.end, ...Object.keys(p).filter((k) => /^end.?game.*points$/i.test(k)));
  // Usually the endgame is already inside the teleop points. Where it isn't, the parts only add up with it.
  const apart = auto !== null && tele !== null && end !== null && end > 0 && auto + tele + foul < score && auto + tele + end + foul <= score;
  const keys = o?.bonus?.length ? o.bonus : Object.keys(p).filter((k) => typeof p[k] === "boolean" && BONUS.test(k) && !/coop|g\d{3}|criteria/i.test(k));
  return { auto, end, foul, rest: tele === null ? null : tele + (apart ? end! : 0), own: Math.max(0, score - foul), bonus: Object.fromEntries(keys.map((k) => [k, p[k] === true])) };
}

// ---------------------------------------------------------------- a team over the event
export interface TeamSum {
  team: number; name: string | null; logo: string | null; lines: RobotMatch[]; n: number;
  auto: number; teleop: number; end: number; total: number; low: number; high: number; sd: number; clean: number;
  /** Teleop and endgame points without the climb. */ scoring: number; climbPoints: number;
  climbs: { tried: number; good: number; levels: Record<string, number> }; autoGood: number;
  accuracy: number | null; shots: number; time: Record<string, number>; by: Record<string, number>;
  /** held: points a match the robots it defended came up short of their own average. Null when we can't tell. */
  defense: { matches: number; seconds: number; held: number | null; fouls: number };
  bonus: Record<string, { got: number; of: number }>;
  official: OfficialTeam; role: string;
}
export interface Check { key: string; red: boolean; ours: number; official: number; typed: boolean; off: boolean; scouts: string[] }
export interface Twice { key: string; team: number; scouts: RobotMatch["scouts"]; off: boolean }
export interface EventSums { teams: TeamSum[]; get: (team: number) => TeamSum; average: { auto: number; teleop: number; end: number; total: number; by: Record<string, number> }; checks: Check[]; twice: Twice[]; /** Robots scouted, of the robots in matches that have an entry. */ seen: number; of: number; last: string | null; packOf: (e: SEntry) => Pack | undefined; stats: (team: number) => TeamStats }

const packOf = (s: Strategy) => (e: SEntry) => (e.pack ? s.packs[`${e.pack}:${e.packv}`] : undefined);

export function eventSums(s: Strategy, recent = 0): EventSums {
  const find = packOf(s), groups = new Map<string, SEntry[]>();
  for (const e of s.entries) if (e.kind === "match" && e.match && e.team && e.station && !e.removed && !e.replaced && find(e)) { const k = `${e.match}:${e.team}`; groups.set(k, [...(groups.get(k) ?? []), e]); }
  const all: RobotMatch[] = [...groups.values()].map((es) => {
    const rs = es.map((e) => one(e, find(e)!)), m = (f: (r: (typeof rs)[number]) => number) => mean(rs.map(f)), top = rs.find((r) => r.level) ?? rs[0]!;
    return {
      key: es[0]!.match!, team: es[0]!.team!, station: es[0]!.station!, auto: m((r) => r.auto), teleop: m((r) => r.teleop), end: m((r) => r.end), total: m((r) => r.auto + r.teleop + r.end), counted: { auto: m((r) => r.cAuto), rest: m((r) => r.cRest) },
      climb: m((r) => r.climb), tried: rs.some((r) => r.tried), level: top.level, trouble: [...new Set(rs.flatMap((r) => r.trouble))], absent: rs.some((r) => r.absent), by: blend(rs.map((r) => r.by)),
      made: m((r) => r.made), missed: m((r) => r.missed), time: blend(rs.map((r) => r.time)), vs: blend(rs.map((r) => r.vs)), defending: m((r) => r.defending), fouls: m((r) => r.fouls),
      scouts: es.map((e, i) => ({ id: e.id, name: e.name, total: rs[i]!.auto + rs[i]!.teleop + rs[i]!.end })),
    };
  });
  const lineAt = new Map(all.map((l) => [`${l.key}:${l.team}`, l]));

  // Our three counts beside the official score. With "use official scores" on, the counted points are then scaled to it.
  const checks: Check[] = [], sides = new Map<string, OfficialSide>();
  for (const m of s.matches) {
    for (const red of [true, false]) {
      const o = officialSide(m, red, s.pack), teams = red ? m.teams.slice(0, 3) : m.teams.slice(3);
      if (!o) continue;
      if (m.score) for (const t of teams) sides.set(`${m.key}:${t}`, o);
      const ls = teams.map((t) => lineAt.get(`${m.key}:${t}`)).filter((l): l is RobotMatch => !!l);
      if (ls.length < 3) continue;
      // A typed score still has the fouls in it, so it only counts as wrong when it's far off.
      const ours = sum(ls.map((l) => l.total)), slack = m.score && m.parts ? 0.2 : 0.35;
      checks.push({ key: m.key, red, ours, official: o.own, typed: !m.score, off: Math.abs(ours - o.own) > Math.max(15, o.own * slack), scouts: ls.flatMap((l) => l.scouts.map((x) => x.name)) });
      if (!s.event.useOfficial) continue;
      const auto = sum(ls.map((l) => l.counted.auto)), rest = sum(ls.map((l) => l.counted.rest));
      const fa = o.auto !== null && auto > 0 ? Math.max(0, o.auto - sum(ls.map((l) => l.auto - l.counted.auto))) / auto : 1;
      const fr = o.rest !== null && rest > 0 ? Math.max(0, o.rest - sum(ls.map((l) => l.teleop + l.end - l.counted.rest))) / rest : 1;
      const qs = new Map((s.pack ? allQuestions(s.pack) : []).map((q) => [q.id, q])), autoIds = new Set(s.pack?.match.auto.map((q) => q.id));
      for (const l of ls) {
        const fixed = (id: string) => !["counter", "number"].includes(qs.get(id)?.type ?? "");
        const endCounted = sum((s.pack?.match.end ?? []).map((q) => (fixed(q.id) ? 0 : l.by[q.id] ?? 0)));
        l.auto += l.counted.auto * (fa - 1); l.end += endCounted * (fr - 1); l.teleop += (l.counted.rest - endCounted) * (fr - 1); l.total = l.auto + l.teleop + l.end;
        for (const id of Object.keys(l.by)) if (!fixed(id)) l.by[id]! *= autoIds.has(id) ? fa : fr;
      }
    }
  }

  // Defense: how far a robot fell short of what it usually scores while someone was on it, shared by time.
  const against = new Map<string, number>();
  for (const l of all) for (const [t, sec] of Object.entries(l.vs)) against.set(`${l.key}:${t}`, (against.get(`${l.key}:${t}`) ?? 0) + sec);
  const free = new Map<number, number[]>();
  for (const l of all) if (!l.absent && (against.get(`${l.key}:${l.team}`) ?? 0) < 10) free.set(l.team, [...(free.get(l.team) ?? []), l.teleop]);
  const held = (l: RobotMatch): number | null => {
    const got = Object.entries(l.vs).filter(([, sec]) => sec >= 5).flatMap(([t, sec]) => { const them = lineAt.get(`${l.key}:${t}`), usual = free.get(Number(t)); return them && usual?.length && !them.absent ? [(mean(usual) - them.teleop) * (sec / against.get(`${l.key}:${t}`)!)] : []; });
    return got.length ? sum(got) : null;
  };

  const make = (team: number): TeamSum => {
    const t = s.teams.find((x) => x.team === team), mine = all.filter((l) => l.team === team).sort((a, b) => matchSort(a.key, b.key)), lines = recent ? mine.slice(-recent) : mine;
    const m = (f: (l: RobotMatch) => number) => mean(lines.map(f)), totals = lines.map((l) => l.total), def = lines.filter((l) => l.defending >= 10), h = def.map(held).filter((x): x is number => x !== null);
    const good = lines.filter((l) => l.climb > 0), levels: Record<string, number> = {}, bonus: TeamSum["bonus"] = {};
    for (const l of good) if (l.level) levels[l.level] = (levels[l.level] ?? 0) + 1;
    const played = s.matches.filter((x) => x.teams.includes(team) && x.key[0] === "q" && sides.has(`${x.key}:${team}`));
    for (const x of recent ? played.slice(-recent) : played) for (const [k, v] of Object.entries(sides.get(`${x.key}:${team}`)!.bonus)) { bonus[k] ??= { got: 0, of: 0 }; bonus[k].of++; if (v) bonus[k].got++; }
    const time = blend(lines.map((l) => l.time)), busy = Object.entries(time).sort((a, b) => b[1] - a[1]), spent = sum(busy.map((x) => x[1])), defending = m((l) => l.defending), made = sum(lines.map((l) => l.made)), missed = sum(lines.map((l) => l.missed));
    const official = s.official?.teams[String(team)] ?? {};
    return {
      team, name: t?.name ?? null, logo: t?.logo ?? null, lines, n: lines.length, auto: m((l) => l.auto), teleop: m((l) => l.teleop), end: m((l) => l.end), total: m((l) => l.total), low: totals.length ? Math.min(...totals) : 0, high: totals.length ? Math.max(...totals) : 0, sd: spread(totals),
      clean: lines.filter((l) => !l.trouble.length).length, scoring: m((l) => l.teleop + l.end - l.climb), climbPoints: m((l) => l.climb), climbs: { tried: lines.filter((l) => l.tried).length, good: good.length, levels }, autoGood: lines.filter((l) => l.auto > 0 && !l.absent).length,
      accuracy: missed && made + missed > 0 ? made / (made + missed) : null, shots: made + missed, time, by: blend(lines.map((l) => l.by)),
      defense: { matches: def.length, seconds: mean(def.map((l) => l.defending)), held: h.length ? mean(h) : null, fouls: mean(def.map((l) => l.fouls)) }, bonus, official,
      role: !lines.length ? "" : spent && defending / spent > 0.3 ? "Defends" : busy[0] && !/scor|collect/i.test(busy[0][0]) ? busy[0][0] : m((l) => l.total) > 0 ? "Scores" : "",
    };
  };
  const nums = new Set([...s.teams.map((t) => t.team), ...all.map((l) => l.team)]), sums = new Map([...nums].map((n) => [n, make(n)]));
  const teams = [...sums.values()].sort((a, b) => a.team - b.team), got = teams.filter((t) => t.n), avg = (f: (t: TeamSum) => number) => mean(got.map(f));
  const started = s.matches.filter((m) => all.some((l) => l.key === m.key)), cache = new Map<number, TeamStats>();
  return {
    teams, get: (n) => { let t = sums.get(n); if (!t) { t = make(n); sums.set(n, t); } return t; }, average: { auto: avg((t) => t.auto), teleop: avg((t) => t.teleop), end: avg((t) => t.end), total: avg((t) => t.total), by: Object.fromEntries([...new Set(got.flatMap((t) => Object.keys(t.by)))].map((k) => [k, avg((t) => t.by[k] ?? 0)])) },
    checks: checks.sort((a, b) => matchSort(b.key, a.key)), twice: all.filter((l) => l.scouts.length > 1).map((l) => { const v = l.scouts.map((x) => x.total), hi = Math.max(...v); return { key: l.key, team: l.team, scouts: l.scouts, off: hi - Math.min(...v) > Math.max(10, hi * 0.25) }; }).sort((a, b) => matchSort(b.key, a.key)),
    seen: started.reduce((n, m) => n + m.teams.filter((t) => lineAt.has(`${m.key}:${t}`)).length, 0), of: started.length * 6, last: all.map((l) => l.key).sort(matchSort).at(-1) ?? null, packOf: find,
    stats: (team) => { let x = cache.get(team); if (!x) { x = teamStats(team, s.entries, find); cache.set(team, x); } return x; },
  };
}

// ---------------------------------------------------------------- what to expect
/** What a robot usually adds: our counts, or an outside estimate while we have none. */
export const usual = (t: TeamSum): { points: number; sd: number; guess: boolean } | null =>
  t.n ? { points: t.total, sd: t.n > 1 ? t.sd : t.total * 0.3, guess: false } : (t.official.epa ?? t.official.opr) !== undefined ? { points: Math.max(0, t.official.epa ?? t.official.opr!), sd: Math.abs(t.official.epa ?? t.official.opr!) * 0.3, guess: true } : null;
/** An alliance's likely score: 8 times in 10 it should land in the range. */
export function expect(ts: TeamSum[]) {
  const u = ts.map(usual), known = u.filter((x): x is NonNullable<typeof x> => !!x);
  if (!known.length) return null;
  const points = sum(known.map((x) => x.points)), wide = 1.28 * Math.sqrt(sum(known.map((x) => x.sd ** 2)));
  return { points, low: Math.max(0, points - wide), high: points + wide, guess: known.some((x) => x.guess), missing: ts.filter((_, i) => !u[i]).map((t) => t.team) };
}

export interface Auto { match: string; spot: Pt | null; pts: Pt[] }
/** A team's drawn autos on the side it plays on this time, newest first. */
export function autosOf(e: EventSums, team: number, red: boolean, turn: "rotate" | "mirror"): Auto[] {
  const side = (p: Pt) => (red ? otherSide(p, turn) : p);
  return e.stats(team).autos.map((a) => { const p = a.path?.p ?? [], pts: Pt[] = []; for (let i = 0; i + 1 < p.length; i += 2) pts.push(side([p[i]!, p[i + 1]!])); return { match: a.match, spot: a.spot && side(a.spot), pts }; }).filter((a) => a.spot || a.pts.length).reverse();
}
/** Where a robot is, `f` (0 to 1) of the way along its auto. */
export function along(a: Auto, f: number): Pt | null {
  const pts = a.spot ? [a.spot, ...a.pts] : a.pts;
  if (pts.length < 2) return pts[0] ?? null;
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]));
  let left = sum(len) * Math.min(1, Math.max(0, f));
  for (let i = 0; i < len.length; i++) { if (left <= len[i]! || i === len.length - 1) { const k = len[i] ? Math.min(1, left / len[i]!) : 0, [a0, b0] = [pts[i]!, pts[i + 1]!]; return [a0[0] + (b0[0] - a0[0]) * k, a0[1] + (b0[1] - a0[1]) * k]; } left -= len[i]!; }
  return pts.at(-1)!;
}
/** Where two robots' autos cross. soon: they'd be there at about the same time, if both drive at an even pace. */
export function crossings(list: { team: number; auto: Auto }[]): { a: number; b: number; at: Pt; soon: boolean }[] {
  const N = 60, out: { a: number; b: number; at: Pt; soon: boolean }[] = [], walk = list.map((x) => Array.from({ length: N + 1 }, (_, i) => along(x.auto, i / N)));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (list[i]!.auto.pts.length < 1 && list[j]!.auto.pts.length < 1) continue;
    let best: { at: Pt; d: number; soon: boolean } | null = null;
    for (let a = 0; a <= N; a++) for (let b = 0; b <= N; b++) {
      const p = walk[i]![a], q = walk[j]![b];
      if (!p || !q) continue;
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]), soon = Math.abs(a - b) <= N * 0.12;
      if (d < (soon ? 62 : 14) && (!best || (soon && !best.soon) || (soon === best.soon && d < best.d))) best = { at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d, soon };
    }
    if (best) out.push({ a: list[i]!.team, b: list[j]!.team, at: best.at, soon: best.soon });
  }
  return out;
}

// ---------------------------------------------------------------- picklist
export interface Fit { team: TeamSum; fit: number | null; why: string; value: Record<WeightKey, number | null> }
const VALUE: Record<WeightKey, (t: TeamSum) => number | null> = {
  teleop: (t) => (t.n ? t.scoring : null), auto: (t) => (t.n ? t.auto : null), climb: (t) => (t.n ? t.climbPoints : null), reliable: (t) => (t.n ? t.clean / t.n : null),
  defense: (t) => (t.n ? (t.defense.held === null ? 0 : Math.max(0, t.defense.held - t.defense.fouls)) : null), epa: (t) => t.official.epa ?? null,
};
const BEST: Record<WeightKey, [string, string]> = { teleop: ["Top scorer", "Strong scorer"], auto: ["Best auto here", "Strong auto"], climb: ["Best climber here", "Strong climber"], reliable: ["", ""], defense: ["Best defense here", "Strong defense"], epa: ["", ""] };
export function fits(e: EventSums, w: PickData["weights"], leave: number[] = []): Fit[] {
  const ts = e.teams.filter((t) => !leave.includes(t.team)), rows = ts.map((team) => ({ team, value: Object.fromEntries(WEIGHTS.map(([k]) => [k, VALUE[k](team)])) as Fit["value"] }));
  const top = Object.fromEntries(WEIGHTS.map(([k]) => [k, Math.max(0, ...rows.map((r) => r.value[k] ?? 0))])) as Record<WeightKey, number>;
  const place = (k: WeightKey, v: number) => rows.filter((r) => (r.value[k] ?? -1) > v).length;
  return rows.map(({ team, value }): Fit => {
    let got = 0, of = 0;
    for (const [k] of WEIGHTS) { const v = value[k]; if (v === null || !top[k] || !w[k]) continue; got += w[k] * Math.max(0, v / top[k]); of += w[k]; }
    const good = (["teleop", "auto", "climb", "defense"] as WeightKey[]).flatMap((k) => { const v = value[k]; if (!v) return []; const p = place(k, v); return p < 3 ? [[p, BEST[k][p ? 1 : 0]] as [number, string]] : []; }).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 2);
    const bad = team.n - team.clean, notes = !team.n ? ["Not scouted yet"] : [...good, ...(bad ? [`trouble in ${bad} of ${team.n}`] : team.n >= 4 ? ["never broken down"] : [])];
    const s = notes.join(", ");
    return { team, value, fit: of ? got / of : null, why: s ? s[0]!.toUpperCase() + s.slice(1) : "" };
  // A team nobody has watched can look perfect on one number from another site, so it goes below the ones we've seen.
  }).sort((a, b) => Number(b.team.n > 0) - Number(a.team.n > 0) || (b.fit ?? -1) - (a.fit ?? -1) || a.team.team - b.team.team);
}
/** The final order: teams someone placed by hand first, then the rest by fit. */
export function ordered(f: Fit[], order: number[]): Fit[] {
  const by = new Map(f.map((x) => [x.team.team, x])), first = order.map((t) => by.get(t)).filter((x): x is Fit => !!x), set = new Set(order);
  return [...first, ...f.filter((x) => !set.has(x.team.team))];
}

// ---------------------------------------------------------------- shifts
export type Shift = [match: string, station: string, scout: string];
/**
 * Fills six robots a match from the crew. Everyone keeps the same robot for `block` matches, then the next group comes on.
 * Spare scouts double up on the robots worth knowing twice: our partners and opponents in our next match.
 */
export function planShifts(matches: { key: string; teams: number[] }[], crew: string[], block: number, us: number, spare = true): Shift[] {
  const out: Shift[] = [];
  if (!crew.length) return out;
  let at = 0;
  for (let i = 0; i < matches.length; i++) {
    if (i && i % block === 0) at = (at + 6) % crew.length;
    const m = matches[i]!, on = Array.from({ length: Math.min(6, crew.length) }, (_, k) => crew[(at + k) % crew.length]!);
    on.forEach((id, k) => out.push([m.key, STATIONS[k]!, id]));
    // Doubling up only when there are enough for a full second group, so people still get breaks.
    if (!spare || crew.length < 13) continue;
    const next = matches.slice(i + 1).find((x) => x.teams.includes(us)), extra = Array.from({ length: Math.min(6, crew.length - 12) }, (_, k) => crew[(at + 6 + k) % crew.length]!);
    m.teams.map((t, k) => [t, k] as const).filter(([t]) => t !== us && next?.teams.includes(t)).slice(0, extra.length).forEach(([, k], n) => out.push([m.key, STATIONS[k]!, extra[n]!]));
  }
  return out;
}
