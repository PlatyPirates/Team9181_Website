"use client";
// The match, pit and alliance-notes forms. The draft lives in storage, so leaving and coming back is fine.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { STATIONS, STEPS, allQuestions, finish, matchName, points, stationName, type Answer, type Answers, type Entry, type Pack, type Question } from "@/lib/scouting";
import { putEntries } from "@/lib/scouting-store";
import { useScout, type Draft } from "./state";
import { Ask, type Ctx } from "./Questions";
import { useStayAwake } from "./Codes";
import { PhotoBox } from "./Photo";
import { Btn, box, field, head, Note, muted, Pill } from "./ui";

export function Form({ d, pack, onDone }: { d: Draft; pack: Pack; onDone: (e: Entry | null) => void }) {
  const { setDraft, prefs, setPrefs, bundle, usual, reload, online } = useScout();
  const past = useRef<Answers[]>([]);
  const [undoable, setUndoable] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useStayAwake();

  const latest = useRef(d);
  useEffect(() => { latest.current = d; }, [d]);
  const patch = (p: Partial<Draft>) => { latest.current = { ...latest.current, ...p }; setDraft(latest.current); };
  const set = (id: string, v: Answer | undefined) => {
    const cur = latest.current.a;
    // Dragging the robot is one change, not fifty.
    if (!(Array.isArray(v) && typeof v[0] === "number" && Array.isArray(cur[id]) && past.current.at(-1)?.[id] !== cur[id])) past.current = [...past.current.slice(-59), cur];
    setUndoable(true);
    const a = { ...cur };
    if (v === undefined) delete a[id]; else a[id] = v;
    patch({ a });
  };
  const undo = () => { const a = past.current.pop(); setUndoable(past.current.length > 0); if (a) patch({ a }); };

  const side = (d.station?.[0] === "b" ? "b" : "r") as "r" | "b";
  const teams = bundle?.matches.find(([k]) => k === d.match)?.[1];
  const opponents = d.kind === "match" && teams ? (side === "r" ? teams.slice(3) : teams.slice(0, 3)) : [];
  const ctx: Ctx = {
    pack, a: d.a, set, flip: prefs.flip, onFlip: () => setPrefs({ flip: !prefs.flip }), team: d.team, side: d.kind === "pit" ? "b" : side, opponents,
    usual: d.kind === "match" ? usual(d.team, side) : null, undo, canUndo: undoable,
  };
  const total = pack.timing.reduce((n, p) => n + p.seconds, 0);

  const done = async () => {
    setSaving(true);
    const x = latest.current;
    const until = x.clock ? x.clock + total * 1000 : Infinity;
    const data: Record<string, unknown> = x.kind === "notes" ? { teams: Object.fromEntries(Object.entries(x.notes ?? {}).filter(([, n]) => n.rank || n.note?.trim())) } : finish(allQuestions(pack), x.a, Date.now(), until);
    const e: Entry = {
      id: crypto.randomUUID(), event: bundle!.event.id, kind: x.kind, match: x.match, team: x.team, station: x.station, scout: x.scout[0], name: x.scout[1],
      pack: bundle!.pack?.id ?? null, packv: bundle!.pack?.version ?? null, data, replaces: x.replaces, at: Date.now(),
    };
    try {
      if (!x.practice) await putEntries([{ id: e.id, e, state: "waiting" }]);
      setDraft(null);
      await reload();
      onDone(x.practice ? null : e);
    } catch (er) { setErr(`This didn't save: ${er instanceof Error ? er.message : er}. Don't close the app; try again.`); setSaving(false); }
  };

  const bar = (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--p-border)] bg-[#3f0f1a] px-4 py-2 text-[#fffdf8] sm:px-6">
      <button type="button" className="min-h-[44px] pr-1 text-2xl leading-none" aria-label="Leave this form" onClick={() => setLeaving(true)}>‹</button>
      <span className="font-display text-xl font-bold">{d.kind === "pit" ? "Pit" : matchName(d.match ?? "")}</span>
      <Pill tone={d.kind === "pit" ? "gold" : side === "r" ? "red" : "blue"}>{d.kind === "pit" ? `Team ${d.team}` : d.kind === "notes" ? `${stationName(side)} alliance` : `${stationName(d.station ?? "")} · ${d.team}`}</Pill>
      {d.practice && <Pill>Practice</Pill>}
      <span className="flex-1" />
      <span className="truncate text-sm">{d.scout[1]}{online ? "" : " · Offline"}</span>
    </div>
  );
  const leave = leaving && (
    <div className="m-4 grid gap-3 rounded-2xl border-2 border-[color:var(--p-cta-bg)] p-4">
      <div className="text-lg font-bold">Leave this form?</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Btn main onClick={() => setLeaving(false)}>Keep going</Btn>
        <Btn onClick={() => onDone(null)}>Come back to it later</Btn>
        <Btn alert onClick={() => { setDraft(null); onDone(null); }}>Throw it away</Btn>
      </div>
    </div>
  );
  const save = <Btn main className="min-h-[68px] w-full text-xl" disabled={saving} onClick={done}>{saving ? "Saving…" : d.practice ? "Finish practice" : "Finish and save"}</Btn>;

  if (d.kind === "notes") {
    const three = teams ? (side === "r" ? teams.slice(0, 3) : teams.slice(3)) : [];
    return (
      <div>{bar}{leave}
        <main className="mx-auto grid max-w-3xl gap-4 p-4 sm:p-6">
          <p className={`mb-0 ${muted}`}>Watch the whole alliance. Rank who drove best, and write what the counts won&apos;t show.</p>
          {three.map((t) => {
            const n = d.notes?.[t] ?? {};
            const put = (x: typeof n) => patch({ notes: { ...latest.current.notes, [t]: { ...n, ...x } } });
            return (
              <div key={t} className={box}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className={head}>{t}</div>
                  <div className="flex gap-2">{[1, 2, 3].map((r) => <Btn key={r} on={n.rank === r} className="w-20 px-1" onClick={() => put({ rank: n.rank === r ? undefined : r })}>{["1st", "2nd", "3rd"][r - 1]}</Btn>)}</div>
                </div>
                <textarea aria-label={`Notes about ${t}`} className={`mt-3 ${field}`} rows={2} maxLength={600} value={n.note ?? ""} onChange={(e) => put({ note: e.target.value })} />
              </div>
            );
          })}
          {err && <Note bad>{err}</Note>}
          {save}
        </main>
      </div>
    );
  }

  if (d.kind === "pit") {
    return (
      <div>{bar}{leave}
        <main className="mx-auto grid max-w-3xl gap-6 p-4 sm:p-6">
          <PhotoBox team={d.team!} />
          {pack.pit.map((s) => (
            <section key={s.id} className="grid gap-3"><h2 className="mb-0 font-display text-2xl font-bold text-[color:var(--p-text)]">{s.title}</h2>
              {s.qs.filter((q) => !q.hidden).map((q) => <Ask key={q.id} q={q} c={ctx} />)}
            </section>
          ))}
          {err && <Note bad>{err}</Note>}
          {save}
        </main>
      </div>
    );
  }

  const steps = STEPS.filter((s) => pack.match[s.key].some((q) => !q.hidden));
  const at = Math.min(d.step, steps.length - 1), step = steps[at]!;
  const qs = pack.match[step.key].filter((q) => !q.hidden);
  const go = (i: number) => { patch({ step: i }); window.scrollTo(0, 0); };
  return (
    <div>{bar}
      <div className="flex bg-[color:var(--p-hint-bg)]" role="tablist" aria-label="Parts of the match">
        {steps.map((s, i) => (
          <button key={s.key} type="button" role="tab" aria-selected={i === at} onClick={() => go(i)}
            className={`min-h-[48px] min-w-0 flex-1 border-b-4 px-0.5 text-sm font-semibold sm:text-base ${i === at ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-surface)] portal-surface text-[color:var(--p-text)]" : "border-transparent text-[color:var(--p-accent)]"}`}>{i < at && <span className="hidden sm:inline">✓ </span>}{s.label}</button>
        ))}
      </div>
      {leave}
      <main className="mx-auto grid max-w-[1180px] grid-cols-1 gap-4 p-4 sm:px-6">
        {step.key === "start" && <Robots d={d} patch={patch} />}
        {step.key !== "notes" && <Clock key={d.clock ?? 0} pack={pack} start={d.clock} step={step.key} onStart={() => patch({ clock: Date.now(), step: Math.max(at, steps.findIndex((s) => s.key === "auto")) })} undo={step.key === "start" || qs.some((q) => q.type === "path") ? undefined : undo} canUndo={undoable} />}
        <Columns qs={qs} c={ctx} />
        {err && <Note bad>{err}</Note>}
        {at === steps.length - 1
          ? <><Summary pack={pack} a={d.a} />{save}</>
          : (
            <div className="grid grid-cols-[1fr_2fr] gap-3">
              {at > 0 ? <Btn onClick={() => go(at - 1)}>← {steps[at - 1]!.label}</Btn> : <span />}
              <Btn main className="min-h-[68px]" onClick={() => go(at + 1)}>{at === steps.length - 2 ? "Last step" : `Go to ${steps[at + 1]!.label.toLowerCase()}`} →</Btn>
            </div>
          )}
      </main>
    </div>
  );
}

/** Two columns on a tablet, like the mockups: what scouts tap most on the left, the rest on the right. */
function Columns({ qs, c }: { qs: Question[]; c: Ctx }) {
  const hasField = qs.some((q) => q.type === "path" || q.type === "spot");
  const right = (q: Question) => (hasField ? q.type !== "path" && q.type !== "spot" : q.type === "activity" || q.type === "yesno");
  const l = qs.filter((q) => !right(q)), r = qs.filter(right);
  const list = (x: Question[]): ReactNode => x.map((q) => <Ask key={q.id} q={q} c={c} />);
  if (!l.length || !r.length) return <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-4">{list(qs)}</div>;
  return (
    <div className={`grid grid-cols-1 items-start gap-4 md:gap-5 ${hasField ? "md:grid-cols-[2.1fr_1fr]" : "md:grid-cols-[1.35fr_1fr]"}`}>
      <div className="grid min-w-0 grid-cols-1 gap-4">{list(l)}</div><div className="grid min-w-0 grid-cols-1 gap-4">{list(r)}</div>
    </div>
  );
}

function Robots({ d, patch }: { d: Draft; patch: (p: Partial<Draft>) => void }) {
  const { bundle } = useScout();
  const teams = bundle?.matches.find(([k]) => k === d.match)?.[1];
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className={`justify-self-start py-1 text-base underline ${muted}`} onClick={() => setOpen(true)}>Wrong robot or driver station?</button>;
  return (
    <div className={box}>
      <div className="grid grid-cols-3 gap-2">
        {STATIONS.map((s, i) => <Btn key={s} on={d.station === s} className="px-1 text-base" onClick={() => patch({ station: s, team: teams?.[i] ?? d.team })}>{stationName(s)}{teams && <span className="block text-sm">{teams[i]}</span>}</Btn>)}
      </div>
      <label className="mt-3 block font-semibold">Team number<input className={`mt-1 ${field}`} inputMode="numeric" value={d.team ?? ""} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "").slice(0, 5)); if (n) patch({ team: n }); }} /></label>
    </div>
  );
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function Clock({ pack, start, step, onStart, undo, canUndo }: { pack: Pack; start?: number; step: string; onStart: () => void; undo?: () => void; canUndo: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!start) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [start]);
  const t = start ? Math.max(0, (now - start) / 1000) : 0;
  const total = pack.timing.reduce((n, p) => n + p.seconds, 0);
  const cur = pack.timing.find((_, i) => t < pack.timing.slice(0, i + 1).reduce((n, p) => n + p.seconds, 0));
  const auto = pack.timing.filter((p) => p.step === "auto").reduce((n, p) => n + p.seconds, 0);
  // Like the scoreboard: auto counts down, then the rest of the match counts down.
  const left = Math.ceil((t < auto ? auto : total) - t);
  const behind = cur && ((step === "start" || step === "auto") && cur.step !== "auto" ? "Auto is over" : step === "teleop" && cur.step === "end" ? "Endgame has started" : null);
  return (
    <div className="flex items-stretch gap-3">
      {!start
        ? <Btn main className="min-h-[68px] flex-1 text-xl" onClick={onStart}>▶ Start match</Btn>
        : (
          <div className="flex min-w-0 flex-1 items-center gap-4 rounded-2xl bg-[#3f0f1a] px-4 py-2 text-[#fffdf8]">
            <span className="font-display text-4xl font-bold tabular-nums" role="timer">{cur ? mmss(left) : "0:00"}</span>
            <span className="min-w-0"><span className="block text-lg font-bold leading-tight">{cur ? cur.label : "Match over"}</span><span className={`block text-sm ${behind ? "font-bold text-[#e0c377]" : "opacity-85"}`}>{behind ?? cur?.note ?? ""}</span></span>
          </div>
        )}
      {undo && <Btn disabled={!canUndo} className="px-3 sm:px-6" onClick={undo}>↶ Undo</Btn>}
    </div>
  );
}

function Summary({ pack, a }: { pack: Pack; a: Answers }) {
  const rows = useMemo(() => (["auto", "teleop", "end"] as const).map((k) => [STEPS.find((s) => s.key === k)!.label, points(pack.match[k], a)] as const), [pack, a]);
  if (!rows.some(([, n]) => n)) return null;
  return <p className="mb-0 text-center text-lg">You counted {rows.map(([l, n]) => `${l.toLowerCase()} ${n}`).join(", ")}: <b>{rows.reduce((n, r) => n + r[1], 0)} points</b></p>;
}

export function startDraft(p: Pick<Draft, "kind" | "match" | "team" | "station" | "scout"> & Partial<Draft>): Draft {
  return { a: {}, step: 0, replaces: null, ...p };
}
/** Opens a finished entry again. Saving makes a new one that takes its place. */
export function fixDraft(e: Entry, scout: Draft["scout"]): Draft {
  return startDraft({ kind: e.kind, match: e.match, team: e.team, station: e.station, scout, replaces: e.id,
    ...(e.kind === "notes" ? { notes: (e.data as { teams?: Draft["notes"] }).teams ?? {} } : { a: e.data as Answers }) });
}
