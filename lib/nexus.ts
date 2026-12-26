// Live queue times from Nexus (https://frc.nexus), cut down to what the Match day panel shows.
import { matchKey, OUR_TEAM } from "@/lib/scouting";

export type LiveState = "done" | "field" | "deck" | "queue" | "soon" | "later";
export interface LiveMatch { /** As in sct_matches, with an r for a replay. */ key: string | null; name: string; red: number[]; blue: number[]; state: LiveState; queue: number | null; deck: number | null; field: number | null; start: number | null }
/** `event` is the scouting event these times belong to. */
export interface Live { event: string; asOf: number; queuing: string | null; onField: string | null; ours: LiveMatch[]; news: { text: string; at: number | null }[] }

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const time = (v: unknown) => (typeof v === "number" && v > 0 ? v : null);
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const teams = (v: unknown) => list(v).map(Number).filter((n) => Number.isInteger(n) && n > 0);
const short = (label: string) => label.replace(/^Qualification /, "Match ").slice(0, 40);

/** Nexus lists matches in play order and leaves a finished one "On field", so everything before the last one of those is over. */
export function readNexus(raw: unknown, event: string): Live {
  const r = obj(raw), all = list(r.matches).map(obj);
  const status = (m: Obj) => (text(m.status) ?? "").toLowerCase();
  const now = all.findLastIndex((m) => status(m) === "on field");
  const state = (m: Obj, i: number): LiveState => (i < now ? "done" : i === now ? "field" : status(m) === "on deck" ? "deck" : status(m) === "now queuing" ? "queue" : status(m) === "queuing soon" ? "soon" : "later");
  const ours = all.flatMap((m, i): LiveMatch[] => {
    const red = teams(m.redTeams), blue = teams(m.blueTeams), t = obj(m.times), label = text(m.label);
    if (!label || ![...red, ...blue].includes(OUR_TEAM)) return [];
    return [{ key: matchKey(label), name: short(label), red, blue, state: state(m, i), queue: time(t.estimatedQueueTime), deck: time(t.estimatedOnDeckTime), field: time(t.estimatedOnFieldTime), start: time(t.estimatedStartTime) }];
  });
  const queuing = text(r.nowQueuing), onField = now >= 0 ? text(all[now]!.label) : null;
  return {
    event, asOf: time(r.dataAsOfTime) ?? 0, queuing: queuing && short(queuing), onField: onField && short(onField), ours,
    news: list(r.announcements).map(obj).flatMap((a) => { const s = text(a.announcement) ?? text(a.text); return s ? [{ text: s.slice(0, 300), at: time(a.postedTime) }] : []; }).slice(-2),
  };
}

/** What's in the QR code Nexus gives each team. The key lets people act as that team in Nexus, so treat it like a password. */
export interface TeamCode { event: string; team: number; key: string | null }
/** Reads a link like https://frc.nexus/2026txcle/9181?key=… */
export function readTeamCode(scanned: string): TeamCode | null {
  let u: URL;
  try { u = new URL(scanned.trim()); } catch { return null; }
  const [, event, team] = u.pathname.match(/^\/(demo\d{1,8}|\d{4}[a-z][a-z0-9]{1,11})\/(\d{1,5})\/?$/i) ?? [], key = u.searchParams.get("key");
  return /^(www\.)?frc\.nexus$/i.test(u.hostname) && event && team ? { event: event.toLowerCase(), team: Number(team), key: key && /^[\w-]{8,200}$/.test(key) ? key : null } : null;
}
