"use client";
// Wrap-up page: a Lead types in hours for people who never checked in or out,
// and closes the event in the same step.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { HOURS_AS, type HoursAs } from "@/lib/events";
import { closeWithHours, type ActionState } from "../actions";
import { Field, btnCta, btnGhost, btnSmall, inputCls, muted } from "./ui";

export interface HoursPerson {
  id: string; name: string; note: string;
  /** Checked in (or already entered by a Lead). */
  here: boolean;
  /** Hours so far, or the length of their shift when they never checked in. */
  hours: string;
}
type Row = HoursPerson & { on: boolean; h: string };

const check = "size-4 shrink-0 accent-[color:var(--p-cta-bg)]";
const toNum = (v: string) => (v.trim() === "" ? NaN : Number(v));

export function LeadHours({ eventId, crew, others, defaultHours, hoursAs, travel, done, startOpen }: {
  eventId: string; crew: HoursPerson[]; others: { id: string; name: string }[]; defaultHours: string; hoursAs: HoursAs | ""; travel: number; done: boolean; startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [msg, setMsg] = useState<ActionState | null>(null);
  return (
    <div className="space-y-3">
      {!open && <button type="button" className={btnGhost} onClick={() => { setMsg(null); setOpen(true); }}>{done ? "Change hours" : "Enter or fix hours"}</button>}
      {msg?.message && <p role="status" className="text-sm font-semibold">✓ {msg.message}</p>}
      {open && (
        <HoursForm eventId={eventId} crew={crew} others={others} defaultHours={defaultHours} hoursAs={hoursAs} travel={travel} done={done}
          onCancel={startOpen ? undefined : () => setOpen(false)} onSaved={(r) => { setMsg(r); setOpen(false); }} />
      )}
    </div>
  );
}

function HoursForm({ eventId, crew, others, defaultHours, hoursAs, travel, done, onCancel, onSaved }: {
  eventId: string; crew: HoursPerson[]; others: { id: string; name: string }[]; defaultHours: string; hoursAs: HoursAs | ""; travel: number; done: boolean;
  onCancel?: () => void; onSaved: (r: ActionState) => void;
}) {
  // Nobody checked in: start with everyone ticked. Otherwise tick only who was there.
  const nobody = !crew.some((p) => p.here);
  const [rows, setRows] = useState<Row[]>(() => crew.map((p) => ({ ...p, on: p.here || nobody, h: p.hours })));
  const [all, setAll] = useState(defaultHours);
  const [as, setAs] = useState<HoursAs | "">(hoursAs);
  const [reason, setReason] = useState("");
  const [add, setAdd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const set = (id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const on = rows.filter((r) => r.on);
  const off = rows.length - on.length;
  const total = on.reduce((a, r) => a + (toNum(r.h) || 0), 0);
  const left = others.filter((o) => !rows.some((r) => r.id === o.id));

  function save() {
    const bad = on.find((r) => !(toNum(r.h) > 0 && toNum(r.h) <= 100));
    if (bad) return setError(`Enter ${bad.name}'s hours (more than 0, up to 100), or untick them.`);
    if (!as) return setError("Pick what these hours count as.");
    if (reason.trim().length < 2) return setError("Say briefly why, for example “everyone forgot to check in”.");
    // Send only what changed, so real check-in times stay as they were.
    const changes = rows.flatMap((r) =>
      r.on ? (r.here && toNum(r.h) === toNum(r.hours) ? [] : [{ member_id: r.id, hours: toNum(r.h) }])
        : r.here ? [{ member_id: r.id, hours: 0 }] : []);
    const ask = `${done ? "Save these hours" : "Save these hours and mark the event Done"}?\n\n${on.length} ${on.length === 1 ? "person" : "people"} on the crew list, ${Math.round(total * 100) / 100} hours in all.`
      + (off ? `\n${off} unticked: anyone who signed up is marked a no-show.` : "");
    if (!window.confirm(ask)) return;
    setError(null);
    start(async () => {
      const r = await closeWithHours(eventId, changes, as, reason);
      if (r.error) setError(r.error);
      else onSaved(r);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <label className="flex items-center gap-2">Everyone gets
          <span className="w-20"><input type="number" min={0} max={100} step="any" inputMode="decimal" className={inputCls} value={all} onChange={(e) => setAll(e.target.value)} aria-label="Hours for everyone" /></span> h
        </label>
        <button type="button" className={btnSmall} disabled={!(toNum(all) > 0)} onClick={() => setRows((rs) => rs.map((r) => (r.on ? { ...r, h: all } : r)))}>Apply to everyone ticked</button>
        <button type="button" className={btnSmall} onClick={() => setRows((rs) => rs.map((r) => ({ ...r, on: off > 0 })))}>{off > 0 ? "Tick all" : "Untick all"}</button>
      </div>

      <ul className="divide-y divide-[color:var(--p-border)] rounded-lg border border-[color:var(--p-border)]">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-3 py-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
              <input type="checkbox" className={check} checked={r.on} onChange={(e) => set(r.id, { on: e.target.checked })} />
              <span className="min-w-0">
                <span className={`block break-words font-semibold ${r.on ? "" : "opacity-60"}`}>{r.name}</span>
                <span className={`block text-xs ${muted}`}>{r.note}</span>
              </span>
            </label>
            {r.on ? (
              <span className="flex shrink-0 items-center gap-1.5 text-sm">
                <span className="w-20"><input type="number" min={0} max={100} step="any" inputMode="decimal" className={inputCls} value={r.h} onChange={(e) => set(r.id, { h: e.target.value })} aria-label={`Hours for ${r.name}`} /></span> h
              </span>
            ) : <span className={`shrink-0 text-xs ${muted}`}>wasn&apos;t there</span>}
          </li>
        ))}
        {!rows.length && <li className={`px-3 py-3 text-sm ${muted}`}>Nobody signed up. Add who came below.</li>}
      </ul>

      <div className="flex flex-col gap-2 sm:flex-row">
        <select className={inputCls} value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Add someone who came">
          <option value="">Add someone who came but isn&apos;t listed…</option>
          {left.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <button type="button" className={btnGhost} disabled={!add} onClick={() => {
          const o = left.find((x) => x.id === add);
          if (o) setRows((rs) => [...rs, { ...o, note: "Added now", here: false, hours: defaultHours, on: true, h: all || defaultHours }]);
          setAdd("");
        }}>Add</button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Count these hours as">
          <select className={inputCls} value={as} onChange={(e) => setAs(e.target.value as HoursAs | "")}>
            <option value="">Pick one…</option>
            {HOURS_AS.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}
          </select>
        </Field>
        <Field label="Why" hint="Kept with your name in the change log.">
          <input className={inputCls} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Everyone forgot to check in and out" />
        </Field>
      </div>
      {travel > 0 && <p className={`text-xs ${muted}`}>This event also adds {travel} h of travel to each person, on top of what you enter.</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnCta} disabled={pending || !on.length} onClick={save}>{pending ? "Saving…" : done ? "Save hours" : "Save hours and mark Done"}</button>
        {onCancel && <button type="button" className={btnGhost} disabled={pending} onClick={onCancel}>Cancel</button>}
        <span className={`text-sm ${muted}`}>{on.length} {on.length === 1 ? "person" : "people"} · {Math.round(total * 100) / 100} h</span>
      </div>
      {error && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{error}</p>}
    </div>
  );
}
