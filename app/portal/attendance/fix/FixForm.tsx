"use client";
import { useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { REVIEW_LABEL, clock, dayLabel, duration, fromLocalInput, type FixRow, type HoursFormat, type SessionRow } from "@/lib/attendance";
import { saveEntry, type ActionState } from "../actions";
import { TimesFields, useTimes } from "../_components/times";
import { NoteForm, type PhotoMode } from "../_components/track";
import { Field, btnCta, inputCls, muted, panel } from "../_components/kit";

type Mtg = { eventId: string; key: string; title: string; start: string; end: string };
/** Times to start from instead of the entry's own ("I got here earlier", "I forgot to check in"). */
type Hint = { start?: string; end?: string };

const KINDS = [
  { key: "edit", label: "Change an entry", hint: "Its times, what you did, or both." },
  { key: "missing", label: "Add a time entry", hint: "Forgot to check in, or worked somewhere else." },
] as const;

export function FixForm({ uid, sessions, requests, kind: k0, session: s0, request, hint, meetings, photoMode, fmt = "d2" }: {
  uid: string;
  sessions: SessionRow[];
  /** My requests still waiting. An entry that has one is changed through it. */
  requests: FixRow[];
  kind: "edit" | "missing";
  session: string | null;
  /** A new entry still waiting for approval, to change. */
  request: FixRow | null;
  hint: Hint;
  meetings: Mtg[];
  photoMode: PhotoMode;
  fmt?: HoursFormat;
}) {
  const [kind, setKind] = useState<"edit" | "missing">(k0);
  const [session, setSession] = useState(s0 ?? sessions[0]?.id ?? "");
  const s = sessions.find((x) => x.id === session);
  if (request) return <NewEntry request={request} hint={hint} meetings={meetings} fmt={fmt} />;
  return (
    <div className="space-y-4">
      <fieldset className={panel}>
        <legend className="sr-only">What do you want to do?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map((x) => (
            <label key={x.key} className={`cursor-pointer rounded-lg border p-3 text-sm ${kind === x.key ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"}`}>
              <input type="radio" name="kind" value={x.key} checked={kind === x.key} onChange={() => setKind(x.key)} className="sr-only" />
              <span className="block font-semibold text-[color:var(--p-text)]">{x.label}</span>
              <span className={`block text-xs ${muted}`}>{x.hint}</span>
            </label>
          ))}
        </div>
        {kind === "edit" && (
          <div className="mt-4">
            <Field label="Which entry?">
              {sessions.length ? (
                <select value={session} onChange={(e) => setSession(e.target.value)} className={inputCls}>
                  {sessions.map((x) => (
                    <option key={x.id} value={x.id}>
                      {dayLabel(x.started_at)} · {clock(x.started_at)} – {x.ended_at ? clock(x.ended_at) : "still on deck"}
                      {x.ended_at ? ` (${duration(Date.parse(x.ended_at) - Date.parse(x.started_at), fmt)})` : ""}
                      {x.auto_closed ? " · auto-closed" : ""}{x.kind === "tracked" && x.review !== "approved" ? ` · ${REVIEW_LABEL[x.review ?? ""] ?? ""}` : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <p className={`text-sm ${muted}`}>No entries in the time you can change. Pick &quot;Add a time entry&quot;.</p>
              )}
            </Field>
          </div>
        )}
      </fieldset>
      {kind === "missing" ? <NewEntry request={null} hint={hint} meetings={meetings} fmt={fmt} />
        : s && (s.kind === "tracked" && s.review !== "approved" ? (
          <div className={panel}><NoteForm key={s.id} uid={uid} session={s} photoMode={photoMode} fmt={fmt} editTimes startAt={s.id === s0 ? hint.start : undefined} /></div>
        ) : (
          <EditEntry key={s.id} s={s} waiting={requests.find((r) => r.session_id === s.id) ?? null} hint={s.id === s0 ? hint : {}} fmt={fmt} />
        ))}
    </div>
  );
}

function Sent({ message }: { message?: string }) {
  return (
    <section className={panel}>
      <p role="status" className="text-[color:var(--p-text)]">{message}</p>
      <a href="/portal/attendance/requests" className={`mt-3 ${btnCta}`}>See my requests</a>
    </section>
  );
}

const Waiting = () => <p className="rounded bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]">This is waiting for approval. Saving changes that same request, and nobody is alerted again.</p>;

/** A meeting check-in, or hours that were already approved: the change waits for approval. */
function EditEntry({ s, waiting, hint, fmt }: { s: SessionRow; waiting: FixRow | null; hint: Hint; fmt: HoursFormat }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveEntry, {});
  const times = useTimes(waiting?.want_started_at ?? hint.start ?? s.started_at, waiting ? waiting.want_ended_at ?? s.ended_at : hint.end ?? s.ended_at);
  if (state.ok) return <Sent message={state.message} />;
  return (
    <form onSubmit={submit} className={`${panel} space-y-4`}>
      {waiting && <Waiting />}
      <input type="hidden" name="session" value={s.id} />
      <input type="hidden" name="start" value={times.start} />
      <input type="hidden" name="end" value={times.end} />
      <TimesFields times={times} open={!s.ended_at} fmt={fmt} />
      <Field label={s.kind === "tracked" ? "What did you do?" : "What did you do? (optional)"} hint="Saved with the entry.">
        <textarea name="description" maxLength={1000} rows={3} defaultValue={waiting?.description ?? s.note ?? ""} className={inputCls} />
      </Field>
      <Field label="Why the change?" hint='Needed when the times change. A few words is plenty, for example "phone died" or "forgot to scan".'>
        <input name="reason" maxLength={500} defaultValue={waiting?.reason ?? ""} className={inputCls} />
      </Field>
      {state.error && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      <button type="submit" disabled={pending} className={btnCta}>{pending ? "Saving…" : waiting ? "Save changes" : "Send for approval"}</button>
    </form>
  );
}

function NewEntry({ request: r, hint, meetings, fmt }: { request: FixRow | null; hint: Hint; meetings: Mtg[]; fmt: HoursFormat }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveEntry, {});
  const times = useTimes(r?.want_started_at ?? hint.start, r?.want_ended_at ?? hint.end);
  // The meetings these times overlap, the first one picked unless they say otherwise.
  const a = Date.parse(fromLocalInput(times.start) ?? "");
  const b = Date.parse(fromLocalInput(times.end) ?? "");
  const overlap = a < b ? meetings.filter((m) => Date.parse(m.start) < b && Date.parse(m.end) > a) : [];
  const was = r ? meetings.find((m) => m.eventId === r.meeting_event_id && Date.parse(m.key) === Date.parse(r.meeting_start ?? "")) : undefined;
  const [link, setLink] = useState(was ? `${was.eventId}|${was.key}` : r ? "none" : "");
  const linkVal = link === "none" ? "" : overlap.some((m) => `${m.eventId}|${m.key}` === link) ? link : overlap[0] ? `${overlap[0].eventId}|${overlap[0].key}` : "";
  if (state.ok) return <Sent message={state.message} />;
  return (
    <form onSubmit={submit} className={`${panel} space-y-4`}>
      {r && <><Waiting /><input type="hidden" name="request" value={r.id} /></>}
      <input type="hidden" name="start" value={times.start} />
      <input type="hidden" name="end" value={times.end} />
      <TimesFields times={times} fmt={fmt} />
      <Field label="Link to a meeting" hint={overlap.length ? "Linked time counts as meeting attendance. Pick None for work outside a meeting." : "No meeting overlaps these times, so this counts as tracked hours."}>
        <select name="meeting" value={overlap.length ? linkVal : ""} onChange={(e) => setLink(e.target.value || "none")} disabled={!overlap.length} className={inputCls}>
          <option value="">None</option>
          {overlap.map((m) => (
            <option key={`${m.eventId}|${m.key}`} value={`${m.eventId}|${m.key}`}>
              {m.title} · {dayLabel(m.start)} {clock(m.start)} – {clock(m.end)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="What did you do?" hint='Shown to whoever approves it and saved with the entry. For example "wired the intake motors and tested the arm code".'>
        <textarea name="description" required minLength={5} maxLength={1000} rows={3} defaultValue={r?.description ?? ""} className={inputCls} />
      </Field>
      <Field label="Why wasn't it tracked? (optional)" hint='For example "phone died" or "forgot to scan".'>
        <input name="reason" maxLength={500} defaultValue={r && r.reason !== "Added a time entry" ? r.reason : ""} className={inputCls} />
      </Field>
      {state.error && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      <button type="submit" disabled={pending} className={btnCta}>{pending ? "Saving…" : r ? "Save changes" : "Send for approval"}</button>
    </form>
  );
}
