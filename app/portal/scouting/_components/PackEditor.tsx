"use client";
// Edits a season pack's draft. Nothing reaches the devices until it's published.
import { useEffect, useRef, useState } from "react";
import { rpc } from "@/lib/inventory-client";
import { Q_TYPES, STEPS, newId, type Answer, type Answers, type Option, type Pack, type Period, type QType, type Question } from "@/lib/scouting";
import { Ask } from "@/app/scout/_components/Questions";
import { Field } from "@/components/scouting/Field";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { btnCta, btnGhost, btnSmall, card, inputBase, inputCls, muted } from "./ui";
import { Page, useLoad, useSave, useScouting } from "./shell";
import type { Strategy } from "@/lib/scouting-metrics";

interface Loaded { id: string; name: string; season: number; version: number; draft: Pack }

export function PackEditor({ id }: { id: string }) {
  const { data, err } = useLoad<Loaded | null>(id, () => rpc<Loaded | null>("sct_pack", { p_id: id }));
  if (!data) return <Page title="Season pack" need="packs"><p className={muted}>{err ?? "Loading…"}</p></Page>;
  return <Editor key={id} from={data} />;
}

const move = <T,>(list: T[], i: number, by: number): T[] => { const l = [...list], [x] = l.splice(i, 1); l.splice(i + by, 0, x!); return l; };

function Editor({ from }: { from: Loaded }) {
  const { reload, boot } = useScouting();
  const [name, setName] = useState(from.name);
  const [season, setSeason] = useState(String(from.season));
  const [p, setP] = useState(from.draft);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<string>("timing");
  const { save, busy, mark, clear } = useSave();
  const row = boot.packs.find((x) => x.id === from.id);
  const put = (x: Partial<Pack>) => { setP((o) => ({ ...o, ...x })); setDirty(true); clear(); };
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);

  const store = () => rpc("sct_pack_save", { p_id: from.id, p_name: name, p_season: Number(season) || from.season, p_draft: p });
  const empty = [...STEPS.flatMap((s) => p.match[s.key]), ...p.pit.flatMap((s) => s.qs)].find((q) => !q.label.trim() || ((q.type === "one" || q.type === "many" || q.type === "activity") && !q.options?.some((o) => o.label.trim())));
  const publish = () => save(async () => {
    if (empty) throw new Error(`${empty.label.trim() ? `“${empty.label}” needs at least one choice` : "One question has no wording"}. Fix that first.`);
    if (!p.timing.some((t) => t.seconds > 0)) throw new Error("Add the match timing first.");
    await store(); await rpc("sct_pack_publish", { p_id: from.id }); setDirty(false); await reload();
  }, "✓ Published. Devices get it the next time they're online.");

  const tabs: [string, string][] = [["timing", "Timing"], ...STEPS.map((s) => [s.key, s.label] as [string, string]), ["pit", "Pit"], ["field", "Field"], ["official", "Official score"]];
  const step = STEPS.find((s) => s.key === tab);
  return (
    <Page need="packs" title={name || "Season pack"} sub={row?.version ? `Version ${row.version} is on the devices.${row.changed || dirty ? " It doesn't have your newest changes." : ""}` : "Not published yet, so devices can't use it."}
      actions={<><button className={btnGhost} disabled={busy || !dirty} onClick={() => save(async () => { await store(); setDirty(false); await reload(); })}>Save draft</button><button className={btnCta} disabled={busy} onClick={publish}>Publish</button></>}>
      <div className="mb-3 min-h-6">{mark}</div>
      <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr]">
        <label>Pack name<input className={inputCls} maxLength={80} value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></label>
        <label>Game<input className={inputCls} maxLength={60} value={p.game} onChange={(e) => put({ game: e.target.value })} /></label>
        <label>Season<input className={inputCls} inputMode="numeric" value={season} onChange={(e) => { setSeason(e.target.value.replace(/\D/g, "").slice(0, 4)); setDirty(true); }} /></label>
      </div>
      <nav className="mt-5 flex flex-wrap gap-2" aria-label="Parts of the season pack">
        {tabs.map(([k, l]) => <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "bg-[color:var(--p-hint-bg)] text-[color:var(--p-text)]"}`}>{l}</button>)}
      </nav>
      <div className="mt-4">
        {tab === "timing" && <Timing list={p.timing} set={(timing) => put({ timing })} />}
        {step && <WithPreview pack={p} qs={p.match[step.key]} set={(qs) => put({ match: { ...p.match, [step.key]: qs } })} />}
        {tab === "pit" && <Pit p={p} put={put} />}
        {tab === "field" && <FieldPart p={p} put={put} />}
        {tab === "official" && <OfficialPart p={p} put={put} />}
      </div>
    </Page>
  );
}

function Timing({ list, set }: { list: Period[]; set: (l: Period[]) => void }) {
  const edit = (i: number, x: Partial<Period>) => set(list.map((p, k) => (k === i ? { ...p, ...x } : p)));
  const total = list.reduce((n, p) => n + p.seconds, 0);
  return (
    <div className="grid gap-2">
      <p className={`mb-0 ${muted}`}>The match, in order: {Math.floor(total / 60)}:{String(total % 60).padStart(2, "0")} long. The clock tells scouts when to move to the next part.</p>
      {list.map((p, i) => (
        <div key={p.id} className={`${card} flex flex-wrap items-center gap-2 p-3`}>
          <input aria-label="Name" className={`${inputBase} min-w-0 flex-1 basis-32`} value={p.label} onChange={(e) => edit(i, { label: e.target.value })} />
          <label className="flex items-center gap-1"><input aria-label="Seconds" inputMode="numeric" className={`${inputBase} w-20`} value={p.seconds} onChange={(e) => edit(i, { seconds: Number(e.target.value.replace(/\D/g, "").slice(0, 3)) })} /> s</label>
          <select aria-label="Part of the form" className={inputBase} value={p.step} onChange={(e) => edit(i, { step: e.target.value as Period["step"] })}><option value="auto">Auto</option><option value="teleop">Teleop</option><option value="end">Endgame</option></select>
          <input aria-label="Note for scouts" placeholder="Note for scouts" className={`${inputBase} min-w-0 flex-1 basis-40`} value={p.note ?? ""} onChange={(e) => edit(i, { note: e.target.value || undefined })} />
          <Arrows i={i} n={list.length} go={(by) => set(move(list, i, by))} /><button className={btnSmall} onClick={() => set(list.filter((_, k) => k !== i))}>Remove</button>
        </div>
      ))}
      <button className={`${btnGhost} justify-self-start`} onClick={() => set([...list, { id: newId(), label: "New part", seconds: 30, step: "teleop" }])}>+ Add a part</button>
    </div>
  );
}

const Arrows = ({ i, n, go }: { i: number; n: number; go: (by: number) => void }) => (
  <span className="flex gap-1"><button className={btnSmall} aria-label="Move up" disabled={i === 0} onClick={() => go(-1)}>↑</button><button className={btnSmall} aria-label="Move down" disabled={i === n - 1} onClick={() => go(1)}>↓</button></span>
);

function WithPreview({ pack, qs, set }: { pack: Pack; qs: Question[]; set: (q: Question[]) => void }) {
  return <div className="grid items-start gap-6 lg:grid-cols-2"><Questions qs={qs} set={set} /><Preview pack={pack} qs={qs} /></div>;
}

/** What scouts will see. It works, so you can try it. */
function Preview({ pack, qs }: { pack: Pack; qs: Question[] }) {
  const [a, setA] = useState<Answers>({});
  const [flip, setFlip] = useState(false);
  const set = (id: string, v: Answer | undefined) => setA((o) => { const n = { ...o }; if (v === undefined) delete n[id]; else n[id] = v; return n; });
  return (
    <section aria-label="Preview" className="rounded-2xl border-2 border-dashed border-[color:var(--p-border-strong)] p-4 lg:sticky lg:top-4">
      <div className="mb-3 flex items-center justify-between"><h2 className="mb-0 font-display text-lg font-bold text-[color:var(--p-text)]">Preview</h2><button className={btnSmall} onClick={() => setA({})}>Start over</button></div>
      <div className="grid gap-3">{qs.filter((q) => !q.hidden).map((q) => <Ask key={q.id} q={q} c={{ pack, a, set, flip, onFlip: () => setFlip((f) => !f), team: 9181, side: "b", opponents: [101, 102, 103] }} />)}</div>
    </section>
  );
}

const HAS_OPTIONS: QType[] = ["one", "many", "path", "activity"], HAS_POINTS: QType[] = ["counter", "yesno", "number"];
const num = (s: string) => (s === "" || Number.isNaN(Number(s)) ? undefined : Number(s));

function Questions({ qs, set }: { qs: Question[]; set: (q: Question[]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const edit = (i: number, x: Partial<Question>) => set(qs.map((q, k) => (k === i ? { ...q, ...x } : q)));
  return (
    <div className="grid gap-2">
      {qs.map((q, i) => (
        <div key={q.id} className={`${card} p-3 ${q.hidden ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">
            <button className="min-w-0 flex-1 basis-40 text-left" aria-expanded={open === q.id} onClick={() => setOpen(open === q.id ? null : q.id)}><b className="block truncate">{q.label || "New question"}</b><span className={`text-xs ${muted}`}>{Q_TYPES[q.type]}{q.hidden ? " · hidden" : ""}</span></button>
            <Arrows i={i} n={qs.length} go={(by) => set(move(qs, i, by))} /><button className={btnSmall} onClick={() => setOpen(open === q.id ? null : q.id)}>{open === q.id ? "Close" : "Edit"}</button>
          </div>
          {open === q.id && (
            <div className="mt-3 grid gap-3 border-t border-[color:var(--p-border)] pt-3">
              <label>Wording<input className={inputCls} maxLength={80} value={q.label} onChange={(e) => edit(i, { label: e.target.value })} /></label>
              <label>Help text<input className={inputCls} maxLength={140} value={q.help ?? ""} onChange={(e) => edit(i, { help: e.target.value || undefined })} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label>Type<select className={inputCls} value={q.type} onChange={(e) => {
                  // Answers to the old type can't be read as the new one, so it becomes a new question.
                  const type = e.target.value as QType, id = newId();
                  setOpen(id);
                  edit(i, { id, type, options: HAS_OPTIONS.includes(type) ? q.options ?? [{ id: newId(), label: "" }] : undefined, steps: type === "counter" ? q.steps ?? [1] : undefined, points: HAS_POINTS.includes(type) ? q.points : undefined, costs: undefined });
                }}>{Object.entries(Q_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
                {HAS_POINTS.includes(q.type) && <NumberBox label={q.type === "yesno" ? "Points for yes" : "Points each"} v={q.points} set={(points) => edit(i, { points })} />}
                {q.type === "counter" && <NumberBox label="Points it gives the other side (fouls)" v={q.costs} set={(costs) => edit(i, { costs })} />}
              </div>
              {q.type === "counter" && <Steps v={q.steps ?? [1]} set={(steps) => edit(i, { steps })} />}
              {HAS_OPTIONS.includes(q.type) && <Options q={q} set={(options) => edit(i, { options })} />}
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {q.type === "counter" && <Check label="Big buttons" on={q.big} set={(big) => edit(i, { big })} />}
                {q.type === "yesno" && <Check label="Red, for problems" on={q.alert} set={(alert) => edit(i, { alert })} />}
                <Check label="Hide from scouts" on={q.hidden} set={(hidden) => edit(i, { hidden })} />
              </div>
              <button className={`${btnSmall} justify-self-start`} onClick={() => set(qs.filter((_, k) => k !== i))}>Remove question</button>
            </div>
          )}
        </div>
      ))}
      <button className={`${btnGhost} justify-self-start`} onClick={() => { const id = newId(); set([...qs, { id, type: "counter", label: "", steps: [1] }]); setOpen(id); }}>+ Add a question</button>
    </div>
  );
}

const Check = ({ label, on, set }: { label: string; on?: boolean; set: (v: true | undefined) => void }) => <label className="flex items-center gap-2"><input type="checkbox" checked={!!on} onChange={(e) => set(e.target.checked || undefined)} />{label}</label>;

function NumberBox({ label, v, set }: { label: string; v?: number; set: (n: number | undefined) => void }) {
  const [t, setT] = useState(v === undefined ? "" : String(v));
  return <label>{label}<input inputMode="decimal" className={inputCls} value={t} onChange={(e) => { const x = e.target.value.replace(/[^\d.-]/g, ""); setT(x); set(num(x)); }} /></label>;
}

function Steps({ v, set }: { v: number[]; set: (n: number[]) => void }) {
  const [t, setT] = useState(v.join(", "));
  return <label>Buttons (up to 4, with commas between)<input className={inputCls} value={t} placeholder="1, 5, 10" onChange={(e) => { setT(e.target.value); const n = [...new Set((e.target.value.match(/\d+/g) ?? []).map(Number).filter((x) => x > 0 && x < 1000))].slice(0, 4); if (n.length) set(n); }} /></label>;
}

function Options({ q, set }: { q: Question; set: (o: Option[]) => void }) {
  const list = q.options ?? [];
  const edit = (i: number, x: Partial<Option>) => set(list.map((o, k) => (k === i ? { ...o, ...x } : o)));
  return (
    <div className="grid gap-2">
      <span>{q.type === "path" ? "What can happen at a stop" : "Choices"}</span>
      {list.map((o, i) => (
        <div key={o.id} className="flex flex-wrap items-center gap-2">
          <input aria-label={`Choice ${i + 1}`} className={`${inputBase} min-w-0 flex-1 basis-32`} maxLength={50} value={o.label} onChange={(e) => edit(i, { label: e.target.value })} />
          {(q.type === "one" || q.type === "many") && <input aria-label={`Points for choice ${i + 1}`} placeholder="Points" inputMode="numeric" className={`${inputBase} w-20`} value={o.points ?? ""} onChange={(e) => edit(i, { points: num(e.target.value.replace(/[^\d-]/g, "")) })} />}
          {q.type === "activity" && <Check label="Ask who" on={o.defends} set={(defends) => edit(i, { defends })} />}
          <button className={btnSmall} aria-label={`Remove choice ${i + 1}`} onClick={() => set(list.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <button className={`${btnSmall} justify-self-start`} onClick={() => set([...list, { id: newId(), label: "" }])}>+ Add a choice</button>
    </div>
  );
}

function Pit({ p, put }: { p: Pack; put: (x: Partial<Pack>) => void }) {
  const [at, setAt] = useState(0);
  const i = Math.min(at, p.pit.length - 1), s = p.pit[i];
  const edit = (x: Partial<Pack["pit"][number]>) => put({ pit: p.pit.map((o, k) => (k === i ? { ...o, ...x } : o)) });
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {p.pit.map((x, k) => <button key={x.id} aria-pressed={k === i} className={`${btnSmall} ${k === i ? "font-bold ring-2 ring-[color:var(--p-accent)]" : ""}`} onClick={() => setAt(k)}>{x.title || "Untitled"}</button>)}
        <button className={btnSmall} onClick={() => { put({ pit: [...p.pit, { id: newId(), title: "New section", qs: [] }] }); setAt(p.pit.length); }}>+ Section</button>
      </div>
      {s && (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 basis-48">Section name<input className={inputCls} maxLength={40} value={s.title} onChange={(e) => edit({ title: e.target.value })} /></label>
            <Arrows i={i} n={p.pit.length} go={(by) => { put({ pit: move(p.pit, i, by) }); setAt(i + by); }} />
            <button className={btnSmall} onClick={() => { if (!s.qs.length || window.confirm(`Remove “${s.title}” and its ${s.qs.length} questions?`)) put({ pit: p.pit.filter((_, k) => k !== i) }); }}>Remove section</button></div>
          <WithPreview key={s.id} pack={p} qs={s.qs} set={(qs) => edit({ qs })} />
        </>
      )}
      <p className={`mt-3 text-sm ${muted}`}>Every pit form also has a robot photo at the top.</p>
    </div>
  );
}

/** Which parts of the official score go with ours. Each game names them differently, so they can be picked here if the usual names don't fit. */
function OfficialPart({ p, put }: { p: Pack; put: (x: Partial<Pack>) => void }) {
  const o = p.official ?? {}, edit = (x: Partial<NonNullable<Pack["official"]>>) => { const n = Object.fromEntries(Object.entries({ ...o, ...x }).filter(([, v]) => (Array.isArray(v) ? v.length : v))); put({ official: Object.keys(n).length ? n : undefined }); };
  const { boot } = useScouting(), ev = boot.events.find((e) => e.pack && e.matches && e.active) ?? boot.events.find((e) => e.matches);
  const { data } = useLoad<Strategy | null>(ev?.id ?? "", () => (ev ? rpc<Strategy>("sct_strategy", { p_event: ev.id }).catch(() => null) : Promise.resolve(null)));
  const seen = data?.matches.find((m) => m.parts)?.parts?.red ?? {}, numbers = Object.keys(seen).filter((k) => typeof seen[k] === "number").sort(), yes = Object.keys(seen).filter((k) => typeof seen[k] === "boolean").sort();
  const pick = (k: "auto" | "teleop" | "end", label: string, usual: string) => <label>{label}<input list="official-parts" className={inputCls} maxLength={60} value={o[k] ?? ""} onChange={(e) => edit({ [k]: e.target.value.trim() })} placeholder={usual} /></label>;
  return (
    <div className="grid max-w-2xl gap-3">
      <p className={`mb-0 ${muted}`}>Our counts are compared with these parts of The Blue Alliance&apos;s score. Leave them empty unless the comparison looks wrong: the usual names are found by themselves.{numbers.length ? "" : " The names to pick from show here once an event has official scores."}</p>
      <datalist id="official-parts">{numbers.map((k) => <option key={k} value={k} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-3">{pick("auto", "Auto points", "totalAutoPoints")}{pick("teleop", "Teleop points", "totalTeleopPoints")}{pick("end", "Endgame points", "endGame…Points")}</div>
      <label>Bonus ranking points, separated by commas<input className={inputCls} maxLength={300} defaultValue={o.bonus?.join(", ") ?? ""} onBlur={(e) => edit({ bonus: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} placeholder={yes.filter((k) => /achieved|bonus/i.test(k)).join(", ") || "Found by themselves"} /></label>
    </div>
  );
}

function FieldPart({ p, put }: { p: Pack; put: (x: Partial<Pack>) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const f = p.field, edit = (x: Partial<Pack["field"]>) => put({ field: { ...f, ...x } });
  const pick = async (x?: File) => {
    if (!x) return;
    setErr(null);
    try {
      const small = await shrinkPhoto(x, 180);
      if (small.type !== "image/jpeg" || small.size > 400 * 1024) throw new Error("That picture can't be used. Try a JPG or PNG.");
      const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(small); });
      edit({ image: url });
    } catch (e) { setErr(e instanceof Error ? e.message : "That picture didn't load."); }
    if (file.current) file.current.value = "";
  };
  return (
    <div className="grid max-w-3xl gap-4">
      <Field field={f} label="The field" />
      <p className={`mb-0 ${muted}`}>Use a picture from straight above, cropped to the field walls, twice as wide as it is tall, with the blue driver stations on the left.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button className={btnGhost} onClick={() => file.current?.click()}>{f.image ? "Change picture" : "Use a picture"}</button><input ref={file} type="file" accept="image/*" className="sr-only" aria-label="Field picture" onChange={(e) => pick(e.target.files?.[0])} />
        {f.image ? <button className={btnSmall} onClick={() => edit({ image: null })}>Remove picture</button>
          : <label>Drawing <select className={inputBase} value={f.drawing} onChange={(e) => edit({ drawing: e.target.value as Pack["field"]["drawing"] })}><option value="plain">Plain field</option><option value="rebuilt">2026 REBUILT</option></select></label>}
      </div>
      {err && <p role="alert" className="mb-0 text-[color:var(--p-error-text)]">{err}</p>}
      <label>Red&apos;s side is blue&apos;s side <select className={inputBase} value={f.turn} onChange={(e) => edit({ turn: e.target.value as "rotate" | "mirror" })}><option value="rotate">turned halfway around</option><option value="mirror">mirrored</option></select></label>
    </div>
  );
}
