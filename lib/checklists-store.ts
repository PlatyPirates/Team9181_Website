"use client";
// Ticks are kept on the device first and sent right after, so a dead spot at a venue loses nothing.
// What's still waiting is drawn over the last copy of the list until the database has it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { uploadAppFile } from "@/lib/app-files-client";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { rpc } from "@/lib/inventory-client";
import type { Gone, Item, Stuck } from "@/lib/checklists";
import { offline, sendAlerts } from "@/lib/checklists-client";
import { deviceDb } from "./device-db";

export type Change =
  | { k: "mark"; round: string; n: number } | { k: "gone"; round: string; gone: Gone } | { k: "stuck"; round: string; stuck: Stuck; note: string } | { k: "unstuck"; round: string }
  | { k: "take" } | { k: "drop" } | { k: "photo"; round: string; path: string; file?: File };
export type Op = Change & {
  id: string; uid: string; item: string; title: string; made: number;
  /** When the database took it (performance.now), until a newer copy of the list is on screen. */ sent?: number;
  /** Why it was refused. */ bad?: string; tries?: number;
};

const run = deviceDb("checklists", { ops: "id" });
const keep = (o: Op) => run("ops", "readwrite", (s) => s.put(o)).catch(() => {});
const drop = (id: string) => run("ops", "readwrite", (s) => s.delete(id)).catch(() => {});

export const photoPath = (item: string, file: File) => `items/${item}/${crypto.randomUUID()}-${(file.name || "photo.jpg").replace(/[^\w.-]+/g, "-").slice(-60)}`;

export interface Ops {
  ops: Op[];
  add: (item: { id: string; title: string }, ...c: Change[]) => void;
  /** Takes refused changes off the phone. */
  forget: () => void;
  signin: boolean; failing: boolean;
}

export function useOps(uid: string, onSent: () => void): Ops {
  const [ops, setOps] = useState<Op[]>([]);
  const [signin, setSignin] = useState(false);
  const [failing, setFailing] = useState(false);
  const all = useRef<Op[]>([]);
  const busy = useRef(false);
  const again = useRef(false);
  const told = useRef(onSent);
  useEffect(() => { told.current = onSent; }, [onSent]);
  const put = useCallback((f: (l: Op[]) => Op[]) => { all.current = f(all.current); setOps(all.current); }, []);

  const flush = useCallback(async () => {
    if (busy.current) { again.current = true; return; }
    busy.current = true;
    const mark = (id: string, p: Partial<Op>) => put((l) => l.map((o) => (o.id === id ? { ...o, ...p } as Op : o)));
    let sent = false;
    try {
      do {
        again.current = false;
        for (;;) {
          const wait = all.current.filter((o) => !o.sent && !o.bad);
          if (!wait.length) { setFailing(false); break; }
          const first = wait[0]!;
          if (first.k === "photo" && first.file) {
            // The photo goes up before the tick that needs it.
            const { error } = await uploadAppFile("checklists", first.path, await shrinkPhoto(first.file, 600));
            if (error) {
              if (!navigator.onLine || offline(error) || (first.tries ?? 0) < 3) { mark(first.id, { tries: (first.tries ?? 0) + (navigator.onLine ? 1 : 0) }); setFailing(true); break; }
              const o = { ...first, bad: error };
              mark(o.id, { bad: error }); await keep(o);
              continue;
            }
            mark(first.id, { file: undefined });
            await keep({ ...first, file: undefined });
          }
          // Up to the next photo that still has to go up.
          const cut = wait.findIndex((o, i) => i > 0 && o.k === "photo" && !!o.file);
          const batch = wait.slice(0, Math.min(cut < 0 ? 200 : cut, 200));
          const now = Date.now();
          let r: { ok?: string[]; bad?: Record<string, string>; alerts?: number; signin?: boolean };
          try {
            r = await rpc("chk_send", { p_ops: batch.map((o) => ({ id: o.id, k: o.k, item: o.item, ago: Math.max(0, now - o.made), ...("round" in o ? { round: o.round } : {}), ...(o.k === "mark" ? { n: o.n } : o.k === "gone" ? { gone: o.gone } : o.k === "stuck" ? { stuck: o.stuck, note: o.note } : o.k === "photo" ? { path: o.path } : {}) })) });
          } catch (e) {
            if (/jwt|permission denied|401/i.test(String(e))) setSignin(true); else setFailing(true);
            break;
          }
          if (r.signin) { setSignin(true); break; }
          setSignin(false); setFailing(false);
          const at = performance.now(), ok = new Set(r.ok);
          put((l) => l.map((o) => (ok.has(o.id) ? { ...o, sent: at } : r.bad?.[o.id] ? { ...o, bad: r.bad[o.id] } : o)));
          await Promise.all(batch.map((o) => (ok.has(o.id) ? drop(o.id) : r.bad?.[o.id] ? keep({ ...o, file: undefined, bad: r.bad[o.id] } as Op) : null)));
          if (r.alerts) sendAlerts();
          sent = true;
          if (!ok.size && !Object.keys(r.bad ?? {}).length) break;
        }
      } while (again.current);
    } finally { busy.current = false; }
    if (sent) told.current();
  }, [put]);

  useEffect(() => {
    let live = true;
    run<Op[]>("ops", "readonly", (s) => s.getAll() as IDBRequest<Op[]>).then((l) => {
      if (!live) return;
      const mine = l.filter((o) => o.uid === uid).sort((a, b) => a.made - b.made);
      put((now) => [...mine.filter((o) => !now.some((x) => x.id === o.id)), ...now]);
      flush();
    }).catch(() => {});
    const go = () => { if (document.visibilityState === "visible") flush(); };
    const t = setInterval(() => {
      // Sent long ago: every open list has been read again since.
      if (all.current.some((o) => o.sent && performance.now() - o.sent > 120_000)) put((l) => l.filter((o) => !(o.sent && performance.now() - o.sent > 120_000)));
      if (all.current.some((o) => !o.sent && !o.bad)) go();
    }, 15_000);
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", go);
    return () => { live = false; clearInterval(t); window.removeEventListener("online", go); document.removeEventListener("visibilitychange", go); };
  }, [uid, put, flush]);

  const add = useCallback((item: { id: string; title: string }, ...c: Change[]) => {
    const made = Date.now();
    const l = c.map((x, i) => ({ ...x, id: crypto.randomUUID(), uid, item: item.id, title: item.title, made: made + i }) as Op);
    put((now) => [...now, ...l]);
    Promise.all(l.map(keep)).then(flush);
  }, [uid, put, flush]);
  const forget = useCallback(() => { for (const o of all.current) if (o.bad) drop(o.id); put((l) => l.filter((o) => !o.bad)); }, [put]);
  return useMemo(() => ({ ops, add, forget, signin, failing }), [ops, add, forget, signin, failing]);
}

/** The items with what this person just did drawn in. `asOf` is when the copy was asked for. */
export function overlay<T extends Item>(items: T[], ops: Op[], asOf: number, me: string): T[] {
  const live = ops.filter((o) => !o.bad && !(o.sent && o.sent <= asOf));
  if (!live.length) return items;
  const by = new Map<string, Op[]>();
  for (const o of live) by.set(o.item, [...(by.get(o.item) ?? []), o]);
  return items.map((i) => (by.has(i.id) ? by.get(i.id)!.reduce((x, o) => applyOp(x, o, me), i) : i));
}

function applyOp<T extends Item>(i: T, o: Op, me: string): T {
  const at = new Date(o.made).toISOString();
  if (o.k === "take") return i.who.includes(me) ? i : { ...i, who: [...i.who, me], whose: "direct" };
  if (o.k === "drop") { const who = i.who.filter((w) => w !== me); return { ...i, who, whose: who.length || i.subteam ? "other" : "free" }; }
  if (o.k === "photo") return i.photos.some((p) => p.path === o.path) ? i : { ...i, photos: [...i.photos, { id: o.id, round: o.round, path: o.path, by: me, at, waiting: true }] };
  const m = { ...(i.marks[o.round] ?? { qty: 0, done: false }) };
  const clear = () => { delete m.stuck; delete m.note; delete m.sby; delete m.sat; };
  if (o.k === "mark") { m.qty = Math.min(i.count, o.n); m.done = m.qty >= i.count; m.by = me; m.at = at; delete m.gone; if (m.done) clear(); }
  else if (o.k === "gone") { m.gone = o.gone; m.done = false; m.by = me; m.at = at; clear(); }
  else if (o.k === "stuck") { m.stuck = o.stuck; m.note = o.note || undefined; m.sby = me; m.sat = at; m.done = false; delete m.gone; if (m.qty >= i.count) m.qty = 0; }
  else clear();
  return { ...i, marks: { ...i.marks, [o.round]: m } };
}
