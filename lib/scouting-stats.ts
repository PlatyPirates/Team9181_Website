// What a team's entries add up to. Two scouts on one robot count as one match: their answers are averaged first.
import { allQuestions, matchSort, otherSide, points, type ActivityValue, type Answers, type Pack, type PathValue, type Pt, type Question, type Scores, type WatchValue } from "./scouting";

export interface StatEntry { kind: string; match: string | null; team: number | null; station: string | null; name: string; data: Record<string, unknown>; replaced: boolean; removed: boolean }
export interface MatchLine { key: string; auto: number; teleop: number; end: number; total: number; /** Problems scouts flagged. */ trouble: string[] }
export interface Line { label: string; value: string; detail?: string }
export interface TeamStats { matches: MatchLine[]; average: number; best: number; worst: number; /** Matches without a flagged problem. */ clean: number; groups: { title: string; lines: Line[] }[]; notes: { match: string; by: string; text: string }[]; autos: { match: string; spot: Pt | null; path: PathValue | null }[] }

const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
export const round = (n: number) => String(Math.round(n * 10) / 10);

export function teamStats<E extends StatEntry>(team: number, entries: E[], packOf: (e: E) => Pack | undefined): TeamStats {
  const live = entries.filter((e) => !e.replaced && !e.removed);
  const byMatch = new Map<string, { a: Answers; e: E; pack: Pack }[]>();
  for (const e of live) {
    const pack = packOf(e);
    if (e.kind !== "match" || e.team !== team || !e.match || !pack) continue;
    byMatch.set(e.match, [...(byMatch.get(e.match) ?? []), { a: e.data as Answers, e, pack }]);
  }
  const keys = [...byMatch.keys()].sort(matchSort);
  const matches = keys.map((key): MatchLine => {
    const list = byMatch.get(key)!, part = (k: "auto" | "teleop" | "end") => mean(list.map((x) => points(x.pack.match[k], x.a)));
    const [auto, teleop, end] = [part("auto"), part("teleop"), part("end")];
    const trouble = [...new Set(list.flatMap((x) => Object.values(x.pack.match).flat().filter((q) => q.alert && q.type === "yesno" && x.a[q.id]).map((q) => q.label)))];
    return { key, auto, teleop, end, total: auto + teleop + end, trouble };
  });

  // One value per match for a question, from the entries that have one.
  const per = (q: Question, f: (a: Answers) => number | null) => keys.flatMap((k) => {
    const v = byMatch.get(k)!.filter((x) => allQuestions(x.pack).some((y) => y.id === q.id)).map((x) => f(x.a)).filter((n): n is number => n !== null);
    return v.length ? [mean(v)] : [];
  });
  const share = (l: number[]) => `${l.filter((n) => n >= 0.5).length} of ${l.length} ${l.length === 1 ? "match" : "matches"}`;
  const line = (q: Question): Line | null => {
    switch (q.type) {
      // A counter nobody touched is a zero.
      case "counter": { const l = per(q, (a) => Number(a[q.id] ?? 0)); return l.length ? { label: q.label, value: `${round(mean(l))} a match`, detail: `best ${round(Math.max(...l))}` } : null; }
      case "number": { const l = per(q, (a) => (a[q.id] === undefined ? null : Number(a[q.id]))); return l.length ? { label: q.label, value: round(mean(l)), detail: `best ${round(Math.max(...l))}` } : null; }
      case "rating": { const l = per(q, (a) => (a[q.id] === undefined ? null : Number(a[q.id]))); return l.length ? { label: q.label, value: `${round(mean(l))} of 5`, detail: `rated in ${l.length} ${l.length === 1 ? "match" : "matches"}` } : null; }
      case "stopwatch": { const l = per(q, (a) => (a[q.id] as WatchValue | undefined)?.t ?? null); return l.length ? { label: q.label, value: `${round(mean(l))} s`, detail: `fastest ${round(Math.min(...l))} s` } : null; }
      case "yesno": { const l = per(q, (a) => (a[q.id] ? 1 : 0)); return l.length ? { label: q.label, value: share(l) } : null; }
      case "one": case "many": {
        const got = per(q, (a) => (a[q.id] === undefined ? null : 1)).length;
        const parts = (q.options ?? []).map((o) => ({ o, n: per(q, (a) => { const v = a[q.id]; return v === undefined ? null : (Array.isArray(v) ? (v as string[]).includes(o.id) : v === o.id) ? 1 : 0; }).filter((x) => x >= 0.5).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
        return parts.length ? { label: q.label, value: parts.map((x) => `${x.o.label} (${x.n})`).join(", "), detail: `in ${got} ${got === 1 ? "match" : "matches"}` } : null;
      }
      case "activity": {
        const parts = (q.options ?? []).map((o) => ({ o, s: mean(per(q, (a) => { const v = a[q.id] as ActivityValue | undefined; return v ? v.t[o.id] ?? 0 : null; })) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s);
        return parts.length ? { label: q.label.replace(/^What is it doing now\?$/, "Time spent"), value: parts.map((x) => `${x.o.label} ${Math.round(x.s)} s`).join(", "), detail: "a match" } : null;
      }
      default: return null;
    }
  };
  const latest = keys.length ? byMatch.get(keys[keys.length - 1]!)!.at(-1)!.pack : null;
  const groups = latest ? ([["Auto", latest.match.auto], ["Teleop", latest.match.teleop], ["Endgame", latest.match.end], ["Ratings", latest.match.notes], ["Before the match", latest.match.start]] as const)
    .map(([title, qs]) => ({ title, lines: qs.filter((q) => !q.alert && !q.hidden).map(line).filter((l): l is Line => !!l) })).filter((g) => g.lines.length) : [];

  const notes = keys.flatMap((k) => byMatch.get(k)!.flatMap((x) => allQuestions(x.pack).filter((q) => q.type === "text" && x.a[q.id]).map((q) => ({ match: k, by: x.e.name, text: String(x.a[q.id]) }))));
  for (const e of live) {
    const t = e.kind === "notes" ? (e.data as { teams?: Record<string, { rank?: number; note?: string }> }).teams?.[String(team)] : undefined;
    if (t && e.match && (t.note || t.rank)) notes.push({ match: e.match, by: e.name, text: [t.rank && `Driving ${["1st", "2nd", "3rd"][t.rank - 1]} of its alliance.`, t.note].filter(Boolean).join(" ") });
  }
  notes.sort((a, b) => matchSort(a.match, b.match));

  // Every auto as if the team were blue, so they can be compared.
  const autos = keys.flatMap((k) => byMatch.get(k)!.slice(-1).flatMap((x) => {
    const qs = allQuestions({ ...x.pack, pit: [] }), red = x.e.station?.[0] === "r";
    const at = (p: Pt): Pt => (red ? otherSide(p, x.pack.field?.turn ?? "rotate") : p);
    const spot = x.a[qs.find((q) => q.type === "spot")?.id ?? ""] as Pt | undefined, path = x.a[qs.find((q) => q.type === "path")?.id ?? ""] as PathValue | undefined;
    if (!spot && !path?.p.length) return [];
    const p: number[] = [];
    for (let i = 0; i + 1 < (path?.p.length ?? 0); i += 2) p.push(...at([path!.p[i]!, path!.p[i + 1]!]));
    return [{ match: k, spot: spot ? at(spot) : null, path: path ? { p, s: path.s.map(([a, b, o]): [number, number, string] => [...at([a, b]), o]) } : null }];
  }));
  const totals = matches.map((m) => m.total);
  return { matches, average: mean(totals), best: Math.max(0, ...totals), worst: totals.length ? Math.min(...totals) : 0, clean: matches.filter((m) => !m.trouble.length).length, groups, notes, autos };
}

/** Wins, losses and ties from the official scores, and the average score of the team's alliance. */
export function teamRecord(team: number, matches: [string, number[], string | null, Scores | null][]) {
  const played = matches.flatMap(([k, t, , s]) => { const i = t.indexOf(team); return i < 0 || !s || k[0] === "p" ? [] : [i < 3 ? s : ([s[1], s[0]] as Scores)]; });
  const n = (f: (us: number, them: number) => boolean) => played.filter(([a, b]) => f(a, b)).length;
  return played.length ? { won: n((a, b) => a > b), lost: n((a, b) => a < b), tied: n((a, b) => a === b), average: mean(played.map(([a]) => a)) } : null;
}
