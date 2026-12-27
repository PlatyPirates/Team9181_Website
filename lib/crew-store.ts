"use client";
// What Pit Crew keeps on the device, and how it sends it. Every change is saved here first, so nothing waits for a connection.
import { deviceDb } from "./device-db";
import { uploadFile } from "./files-client";
import type { Pit } from "./match-day";
import { applyOps, applyUses, type Crew, type Op } from "./pit-crew";
import { call, SignInNeeded } from "./scouting-store";

/** `who`: the member or tablet that made it. Another person signing in on this device doesn't send it as theirs. */
export interface KeptOp { id: string; n: number; who: string; op: Op; err?: string }
export interface KeptPhoto { id: string; who: string; problem: string; blob: Blob; at: number; err?: string }
/** The last copy from the portal. */
export interface Copy { who: string; at: number; crew: Crew; pit: Pit | null }

const run = deviceDb("pit-crew", { kv: null, ops: "id", photos: "id" });
const get = <T,>(key: string) => run<T | undefined>("kv", "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
const set = (key: string, v: unknown) => run("kv", "readwrite", (s) => { s.put(v, key); });
export const lastCopy = () => get<Copy>("copy");
export const dropCopy = () => run("kv", "readwrite", (s) => { s.delete("copy"); });
export const getToken = async () => (await get<string>("token")) ?? null;
export const setToken = (t: string | null) => run("kv", "readwrite", (s) => { if (t) s.put(t, "token"); else s.delete("token"); });
export const allOps = async () => (await run<KeptOp[]>("ops", "readonly", (s) => s.getAll() as IDBRequest<KeptOp[]>)).sort((a, b) => a.n - b.n);
export const allPhotos = async () => (await run<KeptPhoto[]>("photos", "readonly", (s) => s.getAll() as IDBRequest<KeptPhoto[]>)).sort((a, b) => a.at - b.at);
let last = 0;
/** Later changes get a higher number, also when several are made in the same millisecond. */
export const putOp = (who: string, op: Op) => { last = Math.max(last + 1, Date.now() * 1000); const n = last; return run("ops", "readwrite", (s) => { s.put({ id: op.id, n, who, op } satisfies KeptOp); }); };
export const putPhoto = (p: KeptPhoto) => run("photos", "readwrite", (s) => { s.put(p); });
export const dropOps = (ids: string[]) => run("ops", "readwrite", (s) => { for (const id of ids) s.delete(id); });
export const dropPhoto = (id: string) => run("photos", "readwrite", (s) => { s.delete(id); });

interface Sent { ok?: string[]; bad?: Record<string, string>; unpaired?: boolean }
const push = async (token: string | null, ops: Op[]) => {
  const r = await call<Sent>("sct_crew_send", { p_token: token, p_ops: ops });
  if (r.unpaired) throw new SignInNeeded(token ? "This tablet was unpaired. Pair it again to send." : "Sign in again to send.");
  return { ok: r.ok ?? [], bad: r.bad ?? {} };
};

/** Sends what this person changed on this device, oldest first. One the portal refuses stays here with the reason. */
export async function send(who: string, token: string | null) {
  const mine = (await allOps()).filter((o) => o.who === who && !o.err);
  for (let i = 0; i < mine.length; i += 50) {
    const part = mine.slice(i, i + 50), { ok, bad } = await push(token, part.map((o) => o.op));
    // The copy here has to hold what was sent before the change itself goes, in case the next download fails.
    const c = await lastCopy(), sent = part.filter((o) => ok.includes(o.id)).map((o) => o.op);
    if (c?.who === who) await set("copy", { ...c, crew: applyOps(c.crew, sent), pit: c.pit && applyUses(c.pit, sent) });
    await run("ops", "readwrite", (s) => { for (const o of part) { if (ok.includes(o.id)) s.delete(o.id); else if (bad[o.id]) s.put({ ...o, err: bad[o.id] }); } });
  }
  if (token) return;
  for (const p of (await allPhotos()).filter((x) => x.who === who && !x.err)) {
    const path = `pit/${p.problem}/${p.id}.jpg`;
    const { error } = await uploadFile("scouting", path, p.blob, { contentType: "image/jpeg" });
    // "Already exists": it got there last time, but the answer didn't come back.
    if (error && !/exist|duplicate/i.test(error.message)) {
      if (!/row-level|not allowed|unauthorized|denied/i.test(error.message)) throw new Error(error.message);
      await putPhoto({ ...p, err: "This photo couldn't be added to that problem." });
      continue;
    }
    const { bad } = await push(null, [{ k: "photo", id: p.id, at: p.at, problem: p.problem, path }]);
    if (bad[p.id]) await putPhoto({ ...p, err: bad[p.id] }); else await dropPhoto(p.id);
  }
}

/** The newest data, or null when nobody is signed in and this isn't a paired tablet. */
export async function fetchCopy(token: string | null): Promise<Copy | null> {
  const [crew, pit] = await Promise.all([call<(Crew & { unpaired?: boolean }) | null>("sct_crew", { p_token: token }), call<Pit | null>("sct_pit", { p_token: token })]);
  if (crew?.unpaired) throw new SignInNeeded("This tablet was unpaired. Pair it again.");
  if (!crew) return null;
  const c: Copy = { who: whoOf(crew, token), at: Date.now(), crew, pit };
  await set("copy", c);
  return c;
}
export const whoOf = (crew: Crew, token: string | null) => crew.id ?? `tablet:${token?.slice(0, 12)}`;
