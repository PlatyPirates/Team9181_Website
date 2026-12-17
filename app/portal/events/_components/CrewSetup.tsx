"use client";
// Edit page: shifts + roles, organizers, and adding people to the crew.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveShiftsRoles, setOrganizers, signUp, type ActionState } from "../actions";
import { Field, btnCta, btnGhost, btnSmall, inputCls, muted, panel } from "./ui";
import { SavedNote } from "./forms";

export interface ShiftDraft { id?: string; label: string; date: string; start: string; end: string; capacity: string; min_needed: string }
export interface RoleDraft { id?: string; name: string; capacity: string; badge_id: string }

export function ShiftsRolesEditor({ eventId, shifts: s0, roles: r0, badges, defaultDate }: {
  eventId: string; shifts: ShiftDraft[]; roles: RoleDraft[]; badges: { id: string; name: string }[]; defaultDate: string;
}) {
  const [shifts, setShifts] = useState(s0);
  const [roles, setRoles] = useState(r0);
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const upS = (i: number, p: Partial<ShiftDraft>) => setShifts((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const upR = (i: number, p: Partial<RoleDraft>) => setRoles((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));

  return (
    <div className={`${panel} space-y-5`}>
      <div>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Shifts</h2>
        <p className={`text-sm ${muted}`}>One shift for the whole event is fine. Split it up for long events (setup, morning, afternoon, teardown).</p>
        <div className="mt-3 space-y-3">
          {shifts.map((s, i) => (
            <div key={s.id ?? `n${i}`} className="grid grid-cols-2 gap-2 rounded-lg border border-[color:var(--p-border)] p-3 sm:grid-cols-[2fr_1.3fr_1fr_1fr_0.8fr_0.8fr_auto]">
              <Field label="Name"><input className={inputCls} value={s.label} maxLength={80} onChange={(e) => upS(i, { label: e.target.value })} /></Field>
              <Field label="Date"><input type="date" className={inputCls} value={s.date} onChange={(e) => upS(i, { date: e.target.value })} /></Field>
              <Field label="From"><input type="time" className={inputCls} value={s.start} onChange={(e) => upS(i, { start: e.target.value })} /></Field>
              <Field label="To"><input type="time" className={inputCls} value={s.end} onChange={(e) => upS(i, { end: e.target.value })} /></Field>
              <Field label="Spots"><input type="number" min={1} className={inputCls} placeholder="Any" value={s.capacity} onChange={(e) => upS(i, { capacity: e.target.value })} /></Field>
              <Field label="Need at least"><input type="number" min={1} className={inputCls} value={s.min_needed} onChange={(e) => upS(i, { min_needed: e.target.value })} /></Field>
              <div className="col-span-2 flex items-end sm:col-span-1">
                {shifts.length > 1 && <button type="button" className={btnSmall} onClick={() => setShifts((xs) => xs.filter((_, k) => k !== i))}>Remove</button>}
              </div>
            </div>
          ))}
        </div>
        <button type="button" className={`${btnGhost} mt-3`} onClick={() => setShifts((xs) => [...xs, { label: `Shift ${xs.length + 1}`, date: xs.at(-1)?.date ?? defaultDate, start: xs.at(-1)?.end ?? "09:00", end: "", capacity: "", min_needed: "" }])}>+ Add a shift</button>
      </div>

      <div>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Roles <span className={`text-sm font-normal ${muted}`}>(optional)</span></h2>
        <p className={`text-sm ${muted}`}>Like Driver, Robot demo, Booth. A role can need a Training badge.</p>
        <div className="mt-3 space-y-3">
          {roles.map((r, i) => (
            <div key={r.id ?? `n${i}`} className="grid grid-cols-2 gap-2 rounded-lg border border-[color:var(--p-border)] p-3 sm:grid-cols-[2fr_0.8fr_2fr_auto]">
              <Field label="Role"><input className={inputCls} value={r.name} maxLength={60} onChange={(e) => upR(i, { name: e.target.value })} /></Field>
              <Field label="Spots"><input type="number" min={1} className={inputCls} placeholder="Any" value={r.capacity} onChange={(e) => upR(i, { capacity: e.target.value })} /></Field>
              <Field label="Needs badge">
                <select className={inputCls} value={r.badge_id} onChange={(e) => upR(i, { badge_id: e.target.value })}>
                  <option value="">No badge needed</option>
                  {badges.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
              <div className="flex items-end"><button type="button" className={btnSmall} onClick={() => setRoles((xs) => xs.filter((_, k) => k !== i))}>Remove</button></div>
            </div>
          ))}
        </div>
        <button type="button" className={`${btnGhost} mt-3`} onClick={() => setRoles((xs) => [...xs, { name: "", capacity: "", badge_id: "" }])}>+ Add a role</button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} className={btnCta}
          onClick={() => start(async () => { const r = await saveShiftsRoles(eventId, shifts, roles); setState(r); if (r.ok) router.refresh(); })}>
          {pending ? "Saving…" : "Save shifts and roles"}
        </button>
        <SavedNote state={state} />
      </div>
    </div>
  );
}

export function OrganizersEditor({ eventId, current, members }: { eventId: string; current: string[]; members: { id: string; name: string; role: string }[] }) {
  const [ids, setIds] = useState(current);
  const [add, setAdd] = useState("");
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? "Someone";
  return (
    <div className={`${panel} space-y-3`}>
      <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Organizers</h2>
      <p className={`text-sm ${muted}`}>Organizers can edit this event, manage the crew list, check people in and fill in the wrap-up.</p>
      <ul className="flex flex-wrap gap-2">
        {ids.map((id) => (
          <li key={id} className="inline-flex items-center gap-1 rounded-full border border-[color:var(--p-border)] px-3 py-1 text-sm">
            {nameOf(id)}
            {ids.length > 1 && <button type="button" aria-label={`Remove ${nameOf(id)}`} className="ml-1 text-[color:var(--p-text-muted)]" onClick={() => setIds((x) => x.filter((y) => y !== id))}>×</button>}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        <select className={inputCls} value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Add an organizer">
          <option value="">Add someone…</option>
          {members.filter((m) => !ids.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.role})</option>)}
        </select>
        <button type="button" className={btnGhost} disabled={!add} onClick={() => { setIds((x) => [...x, add]); setAdd(""); }}>Add</button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} className={btnCta}
          onClick={() => start(async () => { const r = await setOrganizers(eventId, ids); setState(r); if (r.ok) router.refresh(); })}>
          {pending ? "Saving…" : "Save organizers"}
        </button>
        <SavedNote state={state} />
      </div>
    </div>
  );
}

/** Organizer adds someone to the crew (works for invite-only events and over capacity). */
export function AddToCrew({ eventId, shifts, members }: { eventId: string; shifts: { id: string; label: string }[]; members: { id: string; name: string; role: string }[] }) {
  const [who, setWho] = useState("");
  const [shift, setShift] = useState(shifts[0]?.id ?? "");
  const [state, setState] = useState<ActionState>({});
  const [pending, start] = useTransition();
  const router = useRouter();
  const m = members.find((x) => x.id === who);
  return (
    <div className={`${panel} space-y-3`}>
      <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Add someone to the crew</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_auto]">
        <Field label="Person">
          <select className={inputCls} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Pick someone…</option>
            {members.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.role})</option>)}
          </select>
        </Field>
        {shifts.length > 1 ? (
          <Field label="Shift">
            <select className={inputCls} value={shift} onChange={(e) => setShift(e.target.value)}>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
        ) : <span />}
        <div className="flex items-end">
          <button type="button" disabled={pending || !m} className={`${btnCta} w-full sm:w-auto`}
            onClick={() => m && start(async () => { const r = await signUp(eventId, shift, m.id, null, m.role === "student" ? "member" : "helper"); setState(r); if (r.ok) { setWho(""); router.refresh(); } })}>
            {pending ? "Adding…" : "Add"}
          </button>
        </div>
      </div>
      <SavedNote state={state.ok ? { ok: true, message: "Added. We let them know." } : state} />
    </div>
  );
}
