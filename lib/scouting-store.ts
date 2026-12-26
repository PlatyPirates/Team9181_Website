"use client";
// What the offline app keeps on the device (IndexedDB), and how it sends it. Nothing here needs a connection
// to save. An entry stays on the device after it's handed over by QR code, and is sent again when this device
// next gets online; the database keeps one copy.
import { createClient } from "@/utils/supabase/client";
import { uploadFile } from "./files-client";
import type { Bundle, Entry, Scores } from "./scouting";
import type { Strategy } from "./scouting-metrics";

/** waiting: only on this device. handed: a collector scanned it. sent: the portal has it. */
export type State = "waiting" | "handed" | "sent";
export interface Kept { id: string; e: Entry; state: State; /** Scanned from a tablet by this phone. */ carried?: boolean; err?: string }
export interface KeptPhoto { id: string; event: string; team: number; blob: Blob; at: number; err?: string }
export type Identity = { mode: "member"; id: string; name: string; perms: string[] } | { mode: "tablet"; token: string; name: string };

// ---------------------------------------------------------------- IndexedDB
type Store = "kv" | "entries" | "photos";
let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open("scout", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("entries", { keyPath: "id" }); r.result.createObjectStore("photos", { keyPath: "id" }); };
    r.onsuccess = () => { r.result.onclose = () => { opening = null; }; res(r.result); };
    r.onerror = () => { opening = null; rej(r.error); };
  });
  return opening;
}
async function run<T>(store: Store, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db();
  return new Promise<T>((res, rej) => {
    const tx = d.transaction(store, mode);
    const r = f(tx.objectStore(store));
    // Only when the whole write is safely down.
    tx.oncomplete = () => res(r ? r.result : (undefined as T));
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
export const get = <T>(key: string) => run<T | undefined>("kv", "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
export const set = (key: string, v: unknown) => run("kv", "readwrite", (s) => { s.put(v, key); });
export const drop = (key: string) => run("kv", "readwrite", (s) => { s.delete(key); });
export const allEntries = () => run<Kept[]>("entries", "readonly", (s) => s.getAll() as IDBRequest<Kept[]>);
export const putEntries = (ks: Kept[]) => run("entries", "readwrite", (s) => { for (const k of ks) s.put(k); });
export const dropEntries = (ids: string[]) => run("entries", "readwrite", (s) => { for (const id of ids) s.delete(id); });
export const allPhotos = () => run<KeptPhoto[]>("photos", "readonly", (s) => s.getAll() as IDBRequest<KeptPhoto[]>);
export const putPhoto = (p: KeptPhoto) => run("photos", "readwrite", (s) => { s.put(p); });
const dropPhoto = (id: string) => run("photos", "readwrite", (s) => { s.delete(id); });

/** Marks entries, without undoing "sent" if a send finished meanwhile. */
export async function mark(ids: string[], state: State, err: Record<string, string> = {}) {
  const want = new Set([...ids, ...Object.keys(err)]);
  await run("entries", "readwrite", (s) => {
    const r = s.getAll() as IDBRequest<Kept[]>;
    r.onsuccess = () => { for (const k of r.result) if (want.has(k.id) && k.state !== "sent") s.put({ ...k, state: k.id in err ? k.state : state, err: err[k.id] }); };
  });
}

// ---------------------------------------------------------------- talking to Supabase
export class SignInNeeded extends Error {}
const TIMEOUT = 15_000;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  // Arena Wi-Fi can hang for minutes; give up and keep the entries here.
  const { data, error, status } = await createClient().rpc(fn, args).abortSignal(AbortSignal.timeout(TIMEOUT));
  if (error) {
    if (status === 401 || status === 403 || /permission denied|JWT/i.test(error.message)) throw new SignInNeeded("Sign in again to send.");
    throw new Error(status ? error.message.replace(/^.*?ERROR:\s*/, "") : "offline");
  }
  return data as T;
}

export async function pairTablet(code: string): Promise<Identity> {
  const r = await call<{ error?: string; token?: string; name?: string }>("sct_device_pair", { p_code: code });
  if (!r.token) throw new Error(r.error ?? "Couldn't pair.");
  return { mode: "tablet", token: r.token, name: r.name! };
}

/** Who's signed in on this browser, if anyone. Works from the saved session, so it doesn't need a connection. */
export async function signedIn(): Promise<boolean> {
  try { const { data } = await createClient().auth.getSession(); return !!data.session; } catch { return false; }
}

type BundleReply = Partial<Bundle> & { same?: boolean; none?: boolean; unpaired?: boolean; device?: string; me?: { id: string; name: string; perms: string[] } };

/** The newest event, schedule and season pack. bundle is undefined when what's here is current. */
export async function fetchBundle(who: Identity | null, have: string | null): Promise<{ who: Identity | null; bundle?: Bundle | null }> {
  if (who?.mode === "tablet") {
    const r = await call<BundleReply>("sct_device_bundle", { p_token: who.token, p_have: have });
    if (r.unpaired) throw new SignInNeeded("This tablet was unpaired. Pair it again to send.");
    return { who: { ...who, name: r.device ?? who.name }, bundle: r.none ? null : r.same ? undefined : clean(r) };
  }
  const r = await call<BundleReply>("sct_bundle", { p_have: have });
  return { who: r.me ? { mode: "member", ...r.me } : who, bundle: r.none ? null : r.same ? undefined : clean(r) };
}
const clean = (r: BundleReply): Bundle => ({ hash: r.hash!, event: r.event!, teams: r.teams!, matches: r.matches!, pack: r.pack ?? null, scouts: r.scouts!, crew: r.crew ?? [], shifts: r.shifts ?? {} });

let sending: Promise<Record<string, string[]>> | null = null;
/** Sends everything the portal doesn't have yet. Returns which robots it now has, per match. */
export function send(who: Identity): Promise<Record<string, string[]>> {
  sending ??= doSend(who).finally(() => { sending = null; });
  return sending;
}
async function doSend(who: Identity) {
  const coverage: Record<string, string[]> = {};
  const todo = (await allEntries()).filter((k) => k.state !== "sent" && !k.err);
  for (let i = 0; i < todo.length; i += 25) {
    const part = todo.slice(i, i + 25).map((k) => (k.carried ? { ...k.e, qr: true } : k.e));
    const r = who.mode === "tablet"
      ? await call<{ ok: string[]; bad: Record<string, string>; coverage: Record<string, string[]>; unpaired?: boolean }>("sct_device_submit", { p_token: who.token, p_entries: part })
      : await call<{ ok: string[]; bad: Record<string, string>; coverage: Record<string, string[]>; unpaired?: boolean }>("sct_submit", { p_entries: part });
    if (r.unpaired) throw new SignInNeeded("This tablet was unpaired. Pair it again to send.");
    await mark(r.ok, "sent", r.bad);
    Object.assign(coverage, r.coverage);
  }
  if (who.mode === "member") {
    await sendScores();
    for (const p of await allPhotos()) {
      const path = `events/${p.event}/${p.team}/${p.id}.jpg`;
      const { error } = await uploadFile("scouting", path, p.blob, { contentType: "image/jpeg" });
      // "Already exists": it got there last time, but the answer didn't come back.
      if (error && !/exist|duplicate/i.test(error.message)) throw new Error(error.message);
      await call("sct_photo_add", { p_event: p.event, p_team: p.team, p_path: path });
      await dropPhoto(p.id);
    }
  }
  return coverage;
}

// ---------------------------------------------------------------- strategy: plans, picklist, typed scores
export const fetchStrategy = (event: string) => call<Strategy>("sct_strategy", { p_event: event });
/** `match` is null for the picklist. `newer`: someone saved since version `have`, so nothing was written. */
export const saveDoc = (event: string, match: string | null, data: unknown, have: number) =>
  call<{ version?: number; newer?: { data: unknown; version: number } }>("sct_doc_save", { p_event: event, p_match: match, p_data: data, p_have: have });

/** Scores someone typed in, waiting to be sent: "event:match" → [red, blue]. */
export async function typeScore(event: string, match: string, s: Scores) { await set("typed", { ...(await get<Record<string, Scores>>("typed")), [`${event}:${match}`]: s }); }
export async function sendScores() {
  for (const [k, s] of Object.entries((await get<Record<string, Scores>>("typed")) ?? {})) {
    const [event, match] = k.split(":");
    // A match that has since left the schedule can't take a score, so it's dropped instead of stopping everything else.
    await call("sct_score_type", { p_event: event, p_match: match, p_red: s[0], p_blue: s[1] }).catch((e: unknown) => { if (!(e instanceof Error) || !/schedule|look right/.test(e.message)) throw e; });
    const left = (await get<Record<string, Scores>>("typed")) ?? {};
    if (left[k]?.join() === s.join()) { delete left[k]; await set("typed", left); }
  }
}
