"use client";
// The pit screen's battery windows: which one a match gets and how it did, and the list of all of them.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { TeamCode } from "@/lib/nexus";
import { errMsg } from "@/lib/inventory-client";
import { matchName } from "@/lib/scouting";
import { STATUS, TROUBLE, batteryFacts, clock, type Battery, type BatteryStatus, type BatteryUse, type Pit, type Row } from "@/lib/match-day";

export interface Saves {
  use: (match: string, u: Pick<BatteryUse, "battery" | "before" | "after" | "trouble" | "note"> | null) => Promise<void>;
  stream: (url: string | null) => Promise<void>;
  /** Links the event with our Nexus QR code. */
  nexus: (code: TeamCode) => Promise<void>;
  /** When a match started, or null to go back to the schedule. */
  clock: (match: string | null, at: number | null) => Promise<void>;
  battery: (b: { id: string | null; label: string; status: BatteryStatus; note: string; remove?: boolean }) => Promise<void>;
}
export const DOT: Record<BatteryStatus, string> = { ok: "#22a06b", watch: "#d99a1c", out: "#d64545" };
export const matchLabel = (match: string) => `${matchName(match.replace(/r$/, ""))}${match.endsWith("r") ? " replay" : ""}`;

const muted = "text-[color:var(--p-text-muted)]";
export const input = "w-full rounded-lg border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-3 py-2.5 text-lg text-[color:var(--p-text)]";
export const cta = "min-h-12 rounded-xl bg-[color:var(--p-cta-bg)] px-5 font-bold text-[color:var(--p-cta-text)] disabled:opacity-50";
export const ghost = "min-h-12 rounded-xl border-2 border-[color:var(--p-border-strong)] px-4 font-bold text-[color:var(--p-text)] disabled:opacity-50";

function Window({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className="m-auto max-h-[94dvh] w-[min(46rem,96vw)] overflow-y-auto rounded-2xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-5 text-base text-[color:var(--p-text)] backdrop:bg-black/60">
      <div className="mb-4 flex items-center justify-between gap-3"><h2 className="m-0 font-display text-2xl font-bold !text-[color:var(--p-text)]">{title}</h2><button type="button" className={ghost} onClick={onClose}>Close</button></div>
      {children}
    </dialog>
  );
}
export function useSaving() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<void>, then: () => void) => {
    setBusy(true); setErr(null);
    try { await f(); setBusy(false); then(); } catch (e) { setBusy(false); setErr(/fetch|network|load failed/i.test(errMsg(e)) ? "No connection, so this isn't saved yet. Try again in a moment." : errMsg(e)); }
  };
  return { busy, run, note: err && <p role="alert" className="mb-0 font-semibold text-[color:var(--p-error-text)]">{err}</p> };
}
const volts = (v: string) => { const n = Number(v.replace(",", ".")); return v.trim() === "" ? null : n; };
const badVolts = (v: string) => { const n = volts(v); return n !== null && !(n >= 0 && n <= 20); };

export function MatchBattery({ match, name, played, pit, rows, now, saves, onClose, onList }: { match: string; name: string; played: boolean; pit: Pit; rows: Row[]; now: number; saves: Saves; onClose: () => void; onList: () => void }) {
  const had = pit.uses.find((u) => u.event === pit.day?.id && u.match === match);
  const [f, setF] = useState({ battery: had?.battery ?? "", before: had?.before?.toString() ?? "", after: had?.after?.toString() ?? "", trouble: had?.trouble ?? [], note: had?.note ?? "" });
  const { busy, run, note } = useSaving();
  const facts = pit.batteries.map((b) => ({ b, x: batteryFacts(b, pit.uses, rows, pit.day?.id, now) }));
  // Good ones first, the most rested at the front.
  const order = { ok: 0, watch: 1, out: 2 };
  facts.sort((a, z) => order[a.b.status] - order[z.b.status] || (z.x.rest ?? Infinity) - (a.x.rest ?? Infinity) || 0);
  const flip = (t: string) => setF({ ...f, trouble: f.trouble.includes(t) ? f.trouble.filter((x) => x !== t) : [...f.trouble, t] });
  return (
    <Window title={`Battery for ${name}`} onClose={onClose}>
      {!pit.batteries.length ? <><p>No batteries yet. Add each one with the number or name written on it.</p><button type="button" className={cta} onClick={onList}>Add batteries</button></> : (
        <form className="grid gap-5" onSubmit={(e: FormEvent) => { e.preventDefault(); run(() => saves.use(match, { battery: f.battery, before: volts(f.before), after: volts(f.after), trouble: f.trouble, note: f.note.trim() || null }), onClose); }}>
          <fieldset className="m-0 border-0 p-0"><legend className="mb-2 font-bold">Which battery?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {facts.map(({ b, x }) => {
                const on = f.battery === b.id, other = x.ahead.find((r) => r.key !== match);
                return (
                  <button key={b.id} type="button" aria-pressed={on} onClick={() => setF({ ...f, battery: b.id })} className={`rounded-xl border-2 px-3 py-2 text-left ${on ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)] ring-2 ring-[color:var(--p-accent)]" : "border-[color:var(--p-border-strong)]"} ${b.status === "out" && !on ? "opacity-60" : ""}`}>
                    <span className="flex items-center gap-2"><span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: DOT[b.status] }} /><b className="truncate font-display text-xl">{b.label}</b><span className={`ml-auto text-xs ${muted}`}>{STATUS[b.status]}</span></span>
                    <span className={`block text-sm ${muted}`}>{x.last ? `Last ran ${x.last.name}${x.rest !== null ? `, ${x.rest < 60 ? `${x.rest} min` : `${Math.floor(x.rest / 60)} h`} ago` : ""}` : "Not used here yet"}</span>
                    {(other || x.trouble > 0) && <span className="block text-sm font-semibold">{other ? `Set for ${other.name}` : ""}{other && x.trouble ? " · " : ""}{x.trouble ? `⚠ ${x.trouble} ${x.trouble === 1 ? "problem" : "problems"}` : ""}</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            {(["before", "after"] as const).map((k) => <label key={k} className="font-bold">Volts {k}<input inputMode="decimal" className={`${input} mt-1`} value={f[k]} placeholder={k === "before" ? "12.9" : "12.1"} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
          </div>
          <fieldset className="m-0 border-0 p-0"><legend className="mb-2 font-bold">Any problems?{played ? "" : <span className={`font-normal ${muted}`}> You can fill this in after the match.</span>}</legend>
            <div className="flex flex-wrap gap-2">{TROUBLE.map((t) => <button key={t} type="button" aria-pressed={f.trouble.includes(t)} onClick={() => flip(t)} className={`min-h-11 rounded-full border-2 px-4 font-semibold ${f.trouble.includes(t) ? "border-[#b91c1c] bg-[#b91c1c] text-white" : "border-[color:var(--p-border-strong)]"}`}>{t}</button>)}</div>
          </fieldset>
          <label className="font-bold">Note<input className={`${input} mt-1`} maxLength={500} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
          {(badVolts(f.before) || badVolts(f.after)) && <p role="alert" className="mb-0 text-[color:var(--p-error-text)]">Volts should be a number from 0 to 20.</p>}
          {note}
          <div className="flex flex-wrap gap-3">
            <button className={cta} disabled={busy || !f.battery || badVolts(f.before) || badVolts(f.after)}>{busy ? "Saving…" : "Save"}</button>
            {had && <button type="button" className={ghost} disabled={busy} onClick={() => run(() => saves.use(match, null), onClose)}>Clear this match</button>}
          </div>
        </form>
      )}
    </Window>
  );
}

export function BatteryList({ pit, rows, now, saves, onClose }: { pit: Pit; rows: Row[]; now: number; saves: Saves; onClose: () => void }) {
  const [open, setOpen] = useState<string | "new" | null>(pit.batteries.length ? null : "new");
  return (
    <Window title="Batteries" onClose={onClose}>
      <ul className="m-0 grid list-none gap-2 p-0">
        {pit.batteries.map((b) => {
          const x = batteryFacts(b, pit.uses, rows, pit.day?.id, now);
          return (
            <li key={b.id} className="rounded-xl border-2 border-[color:var(--p-border-strong)]">
              <button type="button" aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left">
                <span aria-hidden className="size-3.5 rounded-full" style={{ background: DOT[b.status] }} /><b className="font-display text-xl">{b.label}</b><span className="font-semibold">{STATUS[b.status]}</span>
                <span className={`ml-auto text-sm ${muted}`}>{x.played} {x.played === 1 ? "match" : "matches"}{x.trouble ? ` · ⚠ ${x.trouble} with problems` : ""}</span>
                {b.note && <span className={`w-full text-sm ${muted}`}>{b.note}</span>}
              </button>
              {open === b.id && (
                <div className="grid gap-4 border-t border-[color:var(--p-border)] p-4">
                  <Edit b={b} saves={saves} done={() => setOpen(null)} />
                  {x.history.length > 0 && <ul className="m-0 list-none p-0 text-sm">{x.history.slice(0, 20).map((u) => <History key={`${u.event}${u.match}`} u={u} here={u.event === pit.day?.id} />)}</ul>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4">{open === "new" ? <div className="rounded-xl border-2 border-[color:var(--p-border-strong)] p-4"><Edit key={pit.batteries.length} saves={saves} done={() => {}} /></div> : <button type="button" className={cta} onClick={() => setOpen("new")}>+ Add a battery</button>}</div>
    </Window>
  );
}
function History({ u, here }: { u: BatteryUse; here: boolean }) {
  return (
    <li className="border-t border-[color:var(--p-border)] py-2 first:border-0">
      <b>{matchLabel(u.match)}</b>{here ? "" : `, ${u.eventName}`}{u.before !== null || u.after !== null ? ` · ${u.before ?? "?"} V before, ${u.after ?? "?"} V after` : ""}
      {u.trouble.length > 0 && <span className="font-semibold"> · ⚠ {u.trouble.join(", ")}</span>}
      {u.note && <span className="block">{u.note}</span>}<span className={`block text-xs ${muted}`}>{u.by}, {new Date(u.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} {clock(Date.parse(u.at))}</span>
    </li>
  );
}
function Edit({ b, saves, done }: { b?: Battery; saves: Saves; done: () => void }) {
  const [f, setF] = useState({ label: b?.label ?? "", status: b?.status ?? ("ok" as BatteryStatus), note: b?.note ?? "" });
  const { busy, run, note } = useSaving();
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saves.battery({ id: b?.id ?? null, ...f }), done); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="font-bold">Number or name<input required maxLength={20} className={`${input} mt-1`} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
        <label className="font-bold">Note<input maxLength={500} className={`${input} mt-1`} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <div className="flex flex-wrap gap-2">{(Object.keys(STATUS) as BatteryStatus[]).map((s) => <button key={s} type="button" aria-pressed={f.status === s} onClick={() => setF({ ...f, status: s })} className={`flex min-h-11 items-center gap-2 rounded-full border-2 px-4 font-semibold ${f.status === s ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border-strong)] opacity-75"}`}><span aria-hidden className="size-3 rounded-full" style={{ background: DOT[s] }} />{STATUS[s]}</button>)}</div>
      {note}
      <div className="flex flex-wrap gap-3"><button className={cta} disabled={busy || !f.label.trim()}>{busy ? "Saving…" : b ? "Save" : "Add"}</button>
        {b && <button type="button" className={ghost} disabled={busy} onClick={() => { if (window.confirm(`Remove battery ${b.label}? Its history won't show any more.`)) run(() => saves.battery({ id: b.id, ...f, remove: true }), done); }}>Remove</button>}</div>
    </form>
  );
}
