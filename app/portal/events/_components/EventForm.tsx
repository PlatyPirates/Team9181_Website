"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { SCOPES, wallParts, type EvtEvent, type EvtType, type NearEvent } from "@/lib/events";
import { saveEvent, type ActionState } from "../actions";
import { CalendarMatches } from "./CalendarMatches";
import { Field, btnCta, errorBox, inputCls, muted, panel } from "./ui";

export function EventForm({ mode, types, subteams, event, scouting }: {
  mode: "create" | "pitch" | "edit"; types: EvtType[]; subteams: readonly string[]; event?: EvtEvent; /** They may set up scouting events. */ scouting?: boolean;
}) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveEvent, {});
  const router = useRouter();
  const s = wallParts(event?.starts_at);
  const e = wallParts(event?.all_day && event ? new Date(Date.parse(event.ends_at) - 86400_000).toISOString() : event?.ends_at);
  const c = wallParts(event?.closes_at);
  const [allDay, setAllDay] = useState(!!event?.all_day);
  const [when, setWhen] = useState({ date: s.date, start: s.time || "09:00", end: e.time || "12:00", endDate: e.date !== s.date ? e.date : "" });
  // 9:00 is only a placeholder: Calendar suggestions go by time once they've picked one.
  const [timed, setTimed] = useState(!!event);
  const [linked, setLinked] = useState<NearEvent | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [scope, setScope] = useState<string>(event?.signup_scope ?? "everyone");
  // No type picked up front on a new event, so nobody keeps the first one by accident.
  const [type, setType] = useState(event?.type_key ?? "");
  const t = types.find((x) => x.key === type);
  useEffect(() => {
    if (state.ok && state.id) router.push(`/portal/events/${state.id}`);
  }, [state, router]);

  // Link to a Calendar event: take its time, and its title, place and details where nothing is typed yet.
  const link = (ev: NearEvent) => {
    const a = wallParts(ev.start);
    const z = wallParts(ev.allDay ? new Date(Date.parse(ev.end) - 86400_000).toISOString() : ev.end);
    setAllDay(ev.allDay);
    setWhen((w) => ({ date: a.date, start: ev.allDay ? w.start : a.time, end: ev.allDay ? w.end : z.time, endDate: z.date !== a.date ? z.date : "" }));
    setTimed(true);
    for (const [name, value] of [["title", ev.title], ["location", ev.location], ["summary", ev.description]] as const) {
      const el = form.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
      if (el && !el.value.trim() && value) el.value = value;
    }
    setLinked(ev);
  };

  return (
    <form ref={form} onSubmit={submit} className={`${panel} space-y-5`}>
      {event && <input type="hidden" name="id" value={event.id} />}
      <input type="hidden" name="mode" value={mode} />
      {state.error && <p className={errorBox} role="alert">{state.error}</p>}

      <fieldset className="rounded-xl border-2 border-[color:var(--p-border-strong)] p-4">
        <legend className="px-1 font-display text-xl font-bold text-[color:var(--p-text)]">What kind of event is it?</legend>
        <p className={`mb-3 text-sm ${muted}`}>This decides which hours people get for it. Pick one.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {types.filter((x) => !x.archived || x.key === event?.type_key).map((x) => {
            const on = type === x.key;
            return (
              <label key={x.key}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition-colors focus-within:ring-2 focus-within:ring-[color:var(--p-accent)] ${on ? "" : "border-[color:var(--p-border)] hover:border-[color:var(--p-border-strong)]"}`}
                style={on ? { borderColor: x.color, background: `${x.color}24` } : undefined}>
                <input type="radio" name="type" value={x.key} checked={on} required onChange={() => setType(x.key)} className="mt-1 size-5 shrink-0" style={{ accentColor: x.color }} />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-lg font-bold text-[color:var(--p-text)]">
                    <span className="size-3 shrink-0 rounded-full" style={{ background: x.color }} />{x.name}
                  </span>
                  <span className={`block text-xs ${muted}`}>{x.hour_type ? `Counts as ${x.hour_type} hours` : "No hours"}</span>
                </span>
              </label>
            );
          })}
        </div>
        {!type && <p className="mt-2 text-sm font-semibold text-[color:var(--p-error-text)]">Pick the type before you save.</p>}
      </fieldset>

      <Field label="Title"><input name="title" required maxLength={200} defaultValue={event?.title} className={inputCls} placeholder="Food bank packing night" /></Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Date"><input type="date" name="date" required value={when.date} onChange={(x) => setWhen({ ...when, date: x.target.value })} className={inputCls} /></Field>
        {!allDay && <Field label="Starts"><input type="time" name="start" required value={when.start} onChange={(x) => { setWhen({ ...when, start: x.target.value }); setTimed(true); }} className={inputCls} /></Field>}
        {!allDay && <Field label="Ends"><input type="time" name="end" required value={when.end} onChange={(x) => setWhen({ ...when, end: x.target.value })} className={inputCls} /></Field>}
        <Field label="Ends on (if another day)"><input type="date" name="end_date" value={when.endDate} onChange={(x) => setWhen({ ...when, endDate: x.target.value })} className={inputCls} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="all_day" checked={allDay} onChange={(x) => setAllDay(x.target.checked)} /> All day (or several days, like a competition)</label>
      {mode === "create" && (
        <>
          {linked && <input type="hidden" name="calendar_event_id" value={linked.id} />}
          {linked && <input type="hidden" name="occurrence" value={linked.occurrence} />}
          <CalendarMatches date={when.date} time={timed && when.start ? when.start : null} allDay={allDay} linked={linked} onLink={link} onUnlink={() => setLinked(null)} />
        </>
      )}

      <Field label="Where"><input name="location" maxLength={300} defaultValue={event?.location ?? ""} className={inputCls} placeholder="Harbor Food Bank, 120 Main St" /></Field>
      <Field label="What the crew will do" hint="Shown to everyone on the event page.">
        <textarea name="summary" rows={4} maxLength={5000} defaultValue={event?.summary ?? ""} className={inputCls} />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Who can sign up">
          <select name="scope" value={scope} onChange={(x) => setScope(x.target.value)} className={inputCls}>
            {SCOPES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </Field>
        {scope === "subteam" && (
          <Field label="Subteam">
            <select name="subteam" defaultValue={event?.scope_subteam ?? ""} required className={inputCls}>
              <option value="">Pick one</option>
              {subteams.map((x) => <option key={x}>{x}</option>)}
            </select>
          </Field>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Sign-ups close on" hint="Leave empty to keep them open until it starts.">
          <input type="date" name="closes_date" defaultValue={c.date} className={inputCls} />
        </Field>
        <Field label="at"><input type="time" name="closes_time" defaultValue={c.time} className={inputCls} /></Field>
        <Field label="Students per adult" hint="Warns when there aren't enough adult helpers.">
          <input type="number" name="students_per_adult" min={1} max={50} defaultValue={event?.students_per_adult ?? ""} className={inputCls} />
        </Field>
      </div>

      <div className="space-y-2 text-sm">
        <label className="flex items-start gap-2"><input type="checkbox" name="needs_parent_ok" defaultChecked={event?.needs_parent_ok} className="mt-1" />
          <span>Needs a parent&apos;s OK for each student <span className={muted}>(overnight trips, off-site events)</span></span></label>
        <label className="flex items-start gap-2"><input type="checkbox" name="reflection_required" defaultChecked={event ? event.reflection_required : !!t?.reflection_required} key={type} className="mt-1" />
          <span>Ask everyone who was there for a short reflection</span></label>
        {mode === "create" && !linked && (
          <label className="flex items-start gap-2"><input type="checkbox" name="public" className="mt-1" />
            <span>Show it on the public calendar too</span></label>
        )}
      </div>

      {(t?.key === "competition" || (event?.travel_hours ?? 0) > 0) && (
        <Field label="Travel time credited per person (hours)" hint="Added to everyone's hours when the crew list is marked Done. 0 = none.">
          <input type="number" name="travel_hours" min={0} max={24} step={0.25} defaultValue={event?.travel_hours ?? 0} className={`${inputCls} sm:max-w-[10rem]`} />
        </Field>
      )}

      {mode === "create" && scouting && t?.hour_type === "competition" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="scouting" defaultChecked className="mt-1" />
            <span>Set it up in the Competition app too <span className={muted}>(same name and dates; if it already has an event on these dates, they&apos;re linked)</span></span></label>
          <Field label="FIRST event code (optional)" hint="Such as TXSPA. You can add it later in the Competition app.">
            <input name="scouting_code" maxLength={12} className={inputCls} />
          </Field>
        </div>
      )}

      {mode === "pitch" && (
        <Field label="Why should we do it?" hint="A sentence or two for the mentor or Lead who approves it.">
          <textarea name="pitch_note" rows={3} maxLength={2000} className={inputCls} />
        </Field>
      )}

      <div className="flex flex-wrap gap-3">
        {mode === "create" ? (
          <>
            <button name="status" value="draft" disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save as draft"}</button>
            <button name="status" value="open" disabled={pending} className={btnCta}>Create and open sign-ups</button>
          </>
        ) : (
          <>
            <button disabled={pending} className={btnCta}>{pending ? "Saving…" : mode === "pitch" ? "Send pitch" : event?.status === "draft" ? "Save draft" : "Save"}</button>
            {mode === "edit" && event?.status === "draft" && <button name="status" value="open" disabled={pending} className={btnCta}>Save and publish (open sign-ups)</button>}
          </>
        )}
      </div>
      {mode === "create" && <p className={`text-xs ${muted}`}>{linked ? "It stays linked to the Calendar event." : "It goes on the team Calendar right away."} Add shifts and roles on the next page.</p>}
    </form>
  );
}
