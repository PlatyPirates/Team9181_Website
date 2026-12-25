"use client";
// One control per question type in the season pack.
import { useEffect, useRef, useState } from "react";
import { Field, PathLine, RED, BLUE, Robot, turned } from "@/components/scouting/Field";
import { settleActivity, settleWatch, thin, type ActivityValue, type Answer, type Answers, type Pack, type PathValue, type Pt, type Question, type WatchValue } from "@/lib/scouting";
import { Btn, box, field, head, lbl, muted } from "./ui";

export interface Ctx {
  pack: Pack;
  a: Answers;
  set: (id: string, v: Answer | undefined) => void;
  flip: boolean;
  onFlip: () => void;
  team: number | null;
  side: "r" | "b";
  opponents: number[];
  /** Where this team usually starts, on this alliance's side. */
  usual?: Pt | null;
  undo?: () => void;
  canUndo?: boolean;
}

export function Ask({ q, c }: { q: Question; c: Ctx }) {
  const v = c.a[q.id];
  switch (q.type) {
    case "counter": return <Counter q={q} v={(v as number) ?? 0} set={(n) => c.set(q.id, n || undefined)} />;
    case "yesno": return <Btn on={!!v} alert={q.alert} className="min-h-[72px] w-full" onClick={() => c.set(q.id, v ? undefined : 1)}>{q.alert ? "⚠ " : v ? "✓ " : ""}{q.label}</Btn>;
    case "one": case "many": return <Choices q={q} v={v} set={(x) => c.set(q.id, x)} />;
    case "rating": return (
      <Card q={q}>
        <div className="mt-2 grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((n) => <Btn key={n} on={v === n} className="px-1 text-xl" aria-label={`${q.label}: ${n} of 5`} onClick={() => c.set(q.id, v === n ? undefined : n)}>{n}</Btn>)}
        </div>
        <div className={`mt-1 flex justify-between text-sm ${muted}`}><span>Weak</span><span>Strong</span></div>
      </Card>
    );
    case "text": return (
      <label className={`block ${box}`}><span className={head}>{q.label}</span>{q.help && <span className={`block text-sm ${muted}`}>{q.help}</span>}
        <textarea className={`mt-2 ${field}`} rows={3} maxLength={600} value={(v as string) ?? ""} onChange={(e) => c.set(q.id, e.target.value || undefined)} />
      </label>
    );
    case "number": return (
      <label className={`block ${box}`}><span className={head}>{q.label}</span>{q.help && <span className={`block text-sm ${muted}`}>{q.help}</span>}
        <input className={`mt-2 ${field}`} inputMode="decimal" value={v === undefined ? "" : String(v)} onChange={(e) => {
          const t = e.target.value.replace(",", ".");
          if (t === "") c.set(q.id, undefined); else if (/^\d{1,6}(\.\d{0,2})?$/.test(t)) c.set(q.id, t.endsWith(".") ? t : Number(t));
        }} />
      </label>
    );
    case "stopwatch": return <Watch q={q} v={v as WatchValue | undefined} set={(x) => c.set(q.id, x)} />;
    case "activity": return <Activity q={q} v={v as ActivityValue | undefined} set={(x) => c.set(q.id, x)} opponents={c.opponents} />;
    case "spot": return <Spot q={q} c={c} />;
    case "path": return <Path q={q} c={c} />;
  }
}

const Card = ({ q, children }: { q: Question; children: React.ReactNode }) => (
  <div className={box}><div className={head}>{q.label}</div>{q.help && <div className={`text-sm ${muted}`}>{q.help}</div>}{children}</div>
);

function Counter({ q, v, set }: { q: Question; v: number; set: (n: number) => void }) {
  const steps = q.steps?.length ? q.steps : [1];
  if (q.big) {
    return (
      <div className={box}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><div className={head}>{q.label}</div>{q.help && <div className={`text-sm ${muted}`}>{q.help}</div>}</div>
          <div className="font-display text-5xl font-extrabold tabular-nums text-[color:var(--p-accent)]" aria-live="polite">{v}</div>
        </div>
        <div className="mt-3 flex gap-3">
          {steps.map((s) => <Btn key={s} className="h-[104px] flex-1 px-1 text-4xl sm:h-[132px]" aria-label={`${q.label}: add ${s}`} onClick={() => set(v + s)}>+{s}</Btn>)}
        </div>
        <button type="button" className={`mt-2 min-h-[40px] px-2 text-base font-semibold underline ${muted} disabled:opacity-40`} disabled={!v} onClick={() => set(v - 1)}>Take 1 off</button>
      </div>
    );
  }
  return (
    <div className={`${box} flex flex-wrap items-center justify-between gap-2 py-3`}>
      <div className="min-w-0"><div className="text-lg font-bold leading-tight">{q.label}</div>{q.help && <div className={`text-sm ${muted}`}>{q.help}</div>}</div>
      <div className="flex items-center gap-2">
        <Btn className="w-14 px-0" disabled={!v} aria-label={`${q.label}: take 1 off`} onClick={() => set(v - 1)}>−1</Btn>
        <span className="w-11 text-center font-display text-2xl font-bold tabular-nums">{v}</span>
        {steps.map((s) => <Btn key={s} className="w-16 px-0 text-xl" aria-label={`${q.label}: add ${s}`} onClick={() => set(v + s)}>+{s}</Btn>)}
      </div>
    </div>
  );
}

function Choices({ q, v, set }: { q: Question; v: Answer | undefined; set: (x: Answer | undefined) => void }) {
  const many = q.type === "many", have = many ? ((v as string[]) ?? []) : [];
  const pick = (id: string) => {
    if (!many) { set(v === id ? undefined : id); return; }
    const next = have.includes(id) ? have.filter((x) => x !== id) : [...have, id];
    set(next.length ? next : undefined);
  };
  return (
    <Card q={q}>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(q.options ?? []).map((o) => <Btn key={o.id} on={many ? have.includes(o.id) : v === o.id} onClick={() => pick(o.id)}>{o.label}</Btn>)}
      </div>
    </Card>
  );
}

/** Re-renders while something is being timed. */
function useTick(on: boolean) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

function Watch({ q, v, set }: { q: Question; v: WatchValue | undefined; set: (x: WatchValue | undefined) => void }) {
  const now = useTick(!!v?.since);
  const t = v ? settleWatch(v, Math.max(now, v.since ?? 0)).t : 0;
  return (
    <div className={`${box} flex flex-wrap items-center justify-between gap-3`}>
      <div className="min-w-0 flex-1"><div className={head}>{q.label}</div>{q.help && <div className={`text-sm ${muted}`}>{q.help}</div>}</div>
      <div className="flex items-center gap-3">
        <span className="font-display text-3xl font-bold tabular-nums">{t.toFixed(1)} s</span>
        <Btn main={!!v?.since} className="w-24" onClick={() => set(v?.since ? settleWatch(v, Date.now()) : { t: v?.t ?? 0, since: Date.now() })}>{v?.since ? "Stop" : "Start"}</Btn>
        {!!v && !v.since && <Btn className="px-3" onClick={() => set(undefined)}>Reset</Btn>}
      </div>
    </div>
  );
}

const nowMs = () => Date.now();

function Activity({ q, v, set, opponents }: { q: Question; v: ActivityValue | undefined; set: (x: ActivityValue | undefined) => void; opponents: number[] }) {
  const now = useTick(!!v?.since);
  const cur = v ? settleActivity(v, Math.max(now, v.since ?? 0)) : { t: {} as Record<string, number>, vs: {} };
  const go = (on: string | undefined, who?: string) => {
    const s = v ? settleActivity(v, nowMs()) : { t: {}, vs: {} };
    set(on ? { ...s, on, who, since: nowMs() } : s);
  };
  const defending = q.options?.find((o) => o.id === v?.on)?.defends;
  return (
    <div className="grid gap-3">
      <div className={lbl}>{q.label}</div>
      <div className="grid grid-cols-2 gap-3">
        {(q.options ?? []).map((o) => (
          <Btn key={o.id} on={v?.on === o.id} className="min-h-[84px]" onClick={() => go(v?.on === o.id ? undefined : o.id)}>
            {o.label}<span className="block text-sm font-semibold tabular-nums opacity-75">{Math.round(cur.t[o.id] ?? 0)} s</span>
          </Btn>
        ))}
      </div>
      {defending && opponents.length > 0 && (
        <div className="rounded-2xl border-2 border-[color:var(--p-cta-bg)] p-3">
          <div className="mb-2 font-bold">Who are they defending?</div>
          <div className="grid grid-cols-3 gap-2">
            {opponents.map((t) => <Btn key={t} on={v?.who === String(t)} className="px-1" onClick={() => go(v!.on, v?.who === String(t) ? undefined : String(t))}>{t}</Btn>)}
          </div>
        </div>
      )}
    </div>
  );
}

function FieldHead({ q, c, children }: { q: Question; c: Ctx; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0"><div className={head}>{q.label}</div>{q.help && <div className={`text-sm ${muted}`}>{q.help}</div>}</div>
      <div className="flex flex-wrap gap-2"><Btn className="min-h-[48px] px-3 text-base" on={c.flip} onClick={c.onFlip}>⇄ Flip field</Btn>{children}</div>
    </div>
  );
}

function Spot({ q, c }: { q: Question; c: Ctx }) {
  const v = c.a[q.id] as Pt | undefined;
  const color = c.side === "r" ? RED : BLUE;
  return (
    <div>
      <FieldHead q={q} c={c}>{!v && c.usual && <Btn className="min-h-[48px] px-3 text-base" onClick={() => c.set(q.id, c.usual!)}>Same as usual</Btn>}</FieldHead>
      <Field field={c.pack.field} flip={c.flip} label={v ? `Robot at ${v[0]}, ${v[1]}` : "Field. Tap where the robot starts."} onDown={(p) => c.set(q.id, p)} onMove={(p) => c.set(q.id, p)}>
        {!v && c.usual && <Robot at={c.usual} flip={c.flip} color={color} text="usual?" ghost />}
        {v && <Robot at={v} flip={c.flip} color={color} text={c.team ? String(c.team) : "Start"} />}
      </Field>
    </div>
  );
}

const NONE: PathValue = { p: [], s: [] };
const toPts = (p: number[]): Pt[] => { const o: Pt[] = []; for (let i = 0; i + 1 < p.length; i += 2) o.push([p[i]!, p[i + 1]!]); return o; };

function Path({ q, c }: { q: Question; c: Ctx }) {
  const v = (c.a[q.id] as PathValue | undefined) ?? NONE;
  // The path starts at the spot answered on this form, so moving the spot moves the start of the line.
  const spotId = [...c.pack.match.start, ...c.pack.pit.flatMap((s) => s.qs)].find((x) => x.type === "spot" && c.a[x.id])?.id;
  const start = spotId ? (c.a[spotId] as Pt) : null;
  const [line, setLine] = useState<Pt[] | null>(null);
  const drawn = useRef<Pt[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const save = (x: PathValue) => c.set(q.id, x.p.length || x.s.length ? x : undefined);

  const up = () => {
    const pts = drawn.current;
    setLine(null);
    drawn.current = [];
    if (!pts.length) return;
    const far = Math.max(...pts.map(([x, y]) => Math.hypot(x - pts[0]![0], y - pts[0]![1])));
    if (far < 14) {
      // A tap: open the stop that's there, or add one.
      const near = v.s.findIndex(([x, y]) => Math.hypot(x - pts[0]![0], y - pts[0]![1]) < 34);
      if (near >= 0) { setOpen(near); return; }
      if (v.s.length >= 9) return;
      save({ ...v, s: [...v.s, [pts[0]![0], pts[0]![1], ""]] });
      setOpen(v.s.length);
      return;
    }
    let all = [...toPts(v.p), ...pts], slack = 5;
    let out = thin(all, slack);
    // Keeps one auto small enough for one QR code, whatever was scribbled.
    while (out.length > 60) { slack *= 1.5; all = out; out = thin(all, slack); }
    save({ ...v, p: out.flat() });
  };
  const live = line ? [...v.p, ...line.flat()] : v.p;
  const stop = open !== null ? v.s[open] : undefined;
  const name = (id: string) => q.options?.find((o) => o.id === id)?.label ?? "Stop";
  return (
    <div>
      <FieldHead q={q} c={c}>
        {c.undo && <Btn className="min-h-[48px] px-3 text-base" disabled={!c.canUndo} onClick={() => { setOpen(null); c.undo!(); }}>↶ Undo</Btn>}
        <Btn className="min-h-[48px] px-3 text-base" disabled={!v.p.length && !v.s.length} onClick={() => { setOpen(null); c.set(q.id, undefined); }}>Clear</Btn>
      </FieldHead>
      <Field field={c.pack.field} flip={c.flip} label={`Field. Path with ${v.s.length} stops.`}
        onDown={(p) => { drawn.current = [p]; setLine([p]); }}
        onMove={(p) => { const l = drawn.current[drawn.current.length - 1]; if (l && Math.hypot(p[0] - l[0], p[1] - l[1]) > 4) { drawn.current = [...drawn.current, p]; setLine(drawn.current); } }}
        onUp={up}>
        <PathLine start={live.length ? start : null} p={live} s={v.s} flip={c.flip} />
        {start && <Robot at={start} flip={c.flip} color={c.side === "r" ? RED : BLUE} text={c.team ? String(c.team) : "Start"} />}
        {stop && (() => { const [x, y] = turned(c.flip, [stop[0], stop[1]]); return <circle cx={x} cy={y} r="28" fill="none" stroke="#c9a24b" strokeWidth="5" pointerEvents="none" />; })()}
      </Field>
      {stop ? (
        <div className={`mt-3 ${box}`}>
          <div className="mb-2 font-bold">What happened at stop {open! + 1}?</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(q.options ?? []).map((o) => (
              <Btn key={o.id} on={stop[2] === o.id} onClick={() => { save({ ...v, s: v.s.map((s, i) => (i === open ? [s[0], s[1], o.id] : s)) }); setOpen(null); }}>{o.label}</Btn>
            ))}
            <Btn alert onClick={() => { save({ ...v, s: v.s.filter((_, i) => i !== open) }); setOpen(null); }}>Remove stop</Btn>
          </div>
        </div>
      ) : v.s.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {v.s.map((s, i) => <Btn key={i} className="min-h-[48px] text-base" onClick={() => setOpen(i)}>{i + 1} {name(s[2])}</Btn>)}
        </div>
      )}
    </div>
  );
}
