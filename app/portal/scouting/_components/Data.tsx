"use client";
// Every entry. This is where Leads check and tidy what came in; Teams.tsx adds it up.
import { useMemo, useState } from "react";
import { downloadCsv, rpc } from "@/lib/inventory-client";
import { viewUrls } from "@/lib/files-client";
import { BLUE, Field, PathLine, RED, Robot } from "@/components/scouting/Field";
import { STEPS, allQuestions, answerText, entryTitle, matchName, matchSort, points, stationName, type Answers, type Entry, type Pack, type PathValue, type Pt, type Question } from "@/lib/scouting";
import { btnGhost, btnSmall, card, inputBase, muted } from "@/app/portal/inventory/_components/ui";
import { Page, useLoad, useSave, useScouting } from "./shell";

export interface Row { id: string; kind: Entry["kind"]; match: string | null; team: number | null; station: string | null; name: string; pack: string | null; packv: number | null; data: Record<string, unknown>; at: string; got: string; via: "direct" | "tablet" | "qr"; replaces: string | null; removed: boolean; replaced: boolean; tablet: string | null; carrier: string | null }
export interface Loaded { entries: Row[]; packs: Record<string, Pack>; field: Pack["field"] | null; photos: { id: string; team: number; path: string; url?: string }[] }
export const packFor = (d: Loaded) => (e: Row): Pack | undefined => (e.pack ? d.packs[`${e.pack}:${e.packv}`] : undefined);
export const PLAIN: Pack["field"] = { drawing: "plain", image: null, turn: "rotate" };

export function EntriesPage() {
  const { boot, can } = useScouting();
  const [picked, setPicked] = useState<string | null>(null);
  const ev = boot.events.find((e) => e.id === picked) ?? boot.events[0];
  const [q, setQ] = useState("");
  const [old, setOld] = useState(false);
  const { save, mark } = useSave();
  const { data, err, reload } = useLoad<Loaded | null>(ev?.id ?? "", async () => {
    if (!ev) return null;
    const d = await rpc<Loaded>("sct_entry_list", { p_event: ev.id });
    const urls = d.photos.length ? await viewUrls("scouting", d.photos.map((p) => p.path)) : {};
    return { ...d, photos: d.photos.map((p) => ({ ...p, url: urls[p.path] })) };
  });
  const rows = useMemo(() => (data?.entries ?? []).filter((e) => (old || (!e.replaced && !e.removed)) && (!q.trim() || String(e.team ?? "").includes(q.trim()) || (e.match && matchName(e.match).toLowerCase().includes(q.trim().toLowerCase())) || e.name.toLowerCase().includes(q.trim().toLowerCase()))), [data, q, old]);
  const twice = useMemo(() => {
    const n = new Map<string, number>();
    for (const e of data?.entries ?? []) if (e.kind === "match" && !e.replaced && !e.removed) n.set(`${e.match}:${e.team}`, (n.get(`${e.match}:${e.team}`) ?? 0) + 1);
    return n;
  }, [data]);
  const packOf = (e: Row) => data ? packFor(data)(e) : undefined;
  const csv = () => {
    const es = rows.filter((e) => e.kind !== "notes" && packOf(e));
    const qs = new Map<string, Question>();
    for (const e of es) for (const x of allQuestions(packOf(e)!)) if (!qs.has(x.id) && x.type !== "path") qs.set(x.id, x);
    const cols = [...qs.values()];
    downloadCsv(`${ev!.code ?? "scouting"}.csv`, [["Kind", "Match", "Team", "Station", "Scout", "Time", ...cols.map((c) => c.label)],
      ...es.sort((a, b) => (a.match && b.match ? matchSort(a.match, b.match) : 0)).map((e) => [e.kind, e.match, e.team, e.station ? stationName(e.station) : "", e.name, e.at,
        ...cols.map((c) => { const v = (e.data as Answers)[c.id]; return v === undefined ? "" : typeof v === "number" ? v : c.type === "spot" ? (v as Pt).join(" ") : answerText(c, v); })])]);
  };
  return (
    <Page title="Data" need="see_data" sub="Everything scouts have sent, to check and tidy. For how a team is doing, open Teams." actions={<button className={btnGhost} disabled={!rows.length} onClick={csv}>Download spreadsheet</button>}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {boot.events.length > 1 && <select aria-label="Event" className={inputBase} value={ev?.id} onChange={(e) => setPicked(e.target.value)}>{boot.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>}
        <input className={inputBase} placeholder="Team, match or scout" aria-label="Find entries" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={old} onChange={(e) => setOld(e.target.checked)} /> Show replaced and removed</label>{mark}
      </div>
      {err && <p role="alert" className="text-[color:var(--p-error-text)]">{err}</p>}
      {data && !rows.length && <p className={muted}>{data.entries.length ? "Nothing matches that." : "Nothing has been scouted yet."}</p>}
      <ul className="grid list-none gap-2 p-0">
        {rows.slice(0, 200).map((e) => {
          const pack = packOf(e), n = pack && e.kind === "match" ? (["auto", "teleop", "end"] as const).map((k) => points(pack.match[k], e.data as Answers)) : null;
          return (
            <li key={e.id}>
              <details className={`${card} ${e.removed || e.replaced ? "opacity-65" : ""}`}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                  <span className="size-3 shrink-0 rounded-full" style={{ background: e.station ? (e.station[0] === "r" ? RED : BLUE) : "#c9a24b" }} aria-hidden /><b>{entryTitle(e)}</b>
                  <span className={`text-sm ${muted}`}>{e.name}</span>
                  {(twice.get(`${e.match}:${e.team}`) ?? 0) > 1 && <span className="rounded-full bg-[color:var(--p-hint-bg)] px-2 text-xs font-semibold">Scouted {twice.get(`${e.match}:${e.team}`)} times</span>}
                  {e.removed ? <span className="text-xs font-semibold">Removed</span> : e.replaced ? <span className="text-xs font-semibold">Replaced</span> : e.replaces ? <span className="text-xs font-semibold">Correction</span> : null}
                  {n && <span className="ml-auto text-sm font-semibold tabular-nums">{n[0]! + n[1]! + n[2]!} points <span className={`font-normal ${muted}`}>({n.join(" + ")})</span></span>}
                </summary>
                <div className="border-t border-[color:var(--p-border)] p-4">
                  <Detail e={e} pack={pack} field={data!.field ?? PLAIN} />
                  {e.kind === "pit" && <Photos list={data!.photos.filter((p) => p.team === e.team)} />}
                  <p className={`mb-0 mt-3 text-sm ${muted}`}>Finished {new Date(e.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}. {e.via === "qr" ? `Scanned by ${e.carrier ?? "a collector"}.` : e.tablet ? `Sent from ${e.tablet}.` : "Sent from their own device."}</p>
                  {can("manage_event") && !e.replaced && <button className={`${btnSmall} mt-3`} onClick={() => save(async () => { await rpc("sct_entry_remove", { p_id: e.id, p_removed: !e.removed }); await reload(); }, e.removed ? "✓ Put back" : "✓ Removed. It's still under “Show replaced and removed”.")}>{e.removed ? "Put it back" : "Remove this entry"}</button>}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
      {rows.length > 200 && <p className={muted}>Showing the newest 200 of {rows.length}. Search to narrow it down.</p>}
      {data && data.photos.length > 0 && !q && <><h2 className="mt-6 font-display text-xl font-bold text-[color:var(--p-text)]">Robot photos</h2><Photos list={data.photos} names /></>}
    </Page>
  );
}

function Photos({ list, names }: { list: Loaded["photos"]; names?: boolean }) {
  if (!list.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-3">
      {list.map((p) => p.url && (
        // eslint-disable-next-line @next/next/no-img-element
        <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Robot ${p.team}`} className="h-36 rounded-lg" loading="lazy" />{names && <span className="block text-center font-bold">{p.team}</span>}</a>
      ))}
    </div>
  );
}

export function Detail({ e, pack, field, stacked }: { e: Row; pack?: Pack; field: Pack["field"]; /** For a narrow column. */ stacked?: boolean }) {
  if (e.kind === "notes") {
    const t = (e.data as { teams?: Record<string, { rank?: number; note?: string }> }).teams ?? {};
    return <dl className="grid gap-2">{Object.entries(t).map(([k, n]) => <div key={k}><dt className="font-bold">{k}{n.rank ? `, driving ${["1st", "2nd", "3rd"][n.rank - 1]}` : ""}</dt><dd className="m-0">{n.note}</dd></div>)}</dl>;
  }
  if (!pack) return <p>This entry&apos;s season pack is gone, so only the raw answers are left: <code className="break-all text-xs">{JSON.stringify(e.data)}</code></p>;
  const a = e.data as Answers;
  const groups = e.kind === "pit" ? pack.pit.map((s) => [s.title, s.qs] as const) : STEPS.map((s) => [s.label, pack.match[s.key]] as const);
  const all = groups.flatMap(([, qs]) => qs);
  const spot = all.find((q) => q.type === "spot" && a[q.id]), path = all.find((q) => q.type === "path" && a[q.id]);
  const p = path && (a[path.id] as PathValue), s = spot ? (a[spot.id] as Pt) : null;
  const color = e.station?.[0] === "r" ? RED : BLUE;
  return (
    <div className={`grid grid-cols-1 gap-5 ${stacked ? "" : "lg:grid-cols-2"}`}>
      {(p || s) && (
        <div><Field field={field} label="Where it started and drove in auto">{p && <PathLine start={p.p.length ? s : null} p={p.p} s={p.s} />}{s && <Robot at={s} color={color} text={String(e.team)} />}</Field>
          {p && p.s.length > 0 && <ol className="mt-2 list-decimal pl-6">{p.s.map(([, , o], i) => <li key={i}>{path!.options?.find((x) => x.id === o)?.label ?? "Stop"}</li>)}</ol>}
        </div>
      )}
      <div className="grid content-start gap-3">
        {groups.map(([t, qs]) => {
          const has = qs.filter((q) => a[q.id] !== undefined && q.type !== "spot" && q.type !== "path");
          return has.length > 0 && <div key={t}><h3 className="mb-1 font-display text-base font-bold text-[color:var(--p-text)]">{t}</h3><dl className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[auto_1fr]">{has.map((q) => <div key={q.id} className="contents"><dt className={muted}>{q.label}</dt><dd className="m-0 font-semibold">{answerText(q, a[q.id])}</dd></div>)}</dl></div>;
        })}
      </div>
    </div>
  );
}
