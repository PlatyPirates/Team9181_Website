"use client";
import { useTransition } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import type { Season, Settings } from "@/lib/attendance";
import { addSeason, deleteSeason, saveSettings, type ActionState } from "../../actions";
import { Field, btnCta, btnSmall, inputCls, muted, panel, sectionTitle } from "../../_components/ui";

const box = "size-4 accent-[color:var(--p-cta-bg)]";

export function SettingsForm({ s, categories }: { s: Settings; categories: { id: string; name: string }[] }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveSettings, {});
  const num = (name: keyof Settings, label: string, min: number, max: number, hint?: string) => (
    <Field label={label} hint={hint}><input type="number" name={name} min={min} max={max} required defaultValue={String(s[name])} className={inputCls} /></Field>
  );
  return (
    <form onSubmit={submit} className="space-y-6">
      <section className={`${panel} space-y-4`}>
        <h2 className={sectionTitle}>Kiosk</h2>
        <Field label="Find my name at the kiosk" hint="Lets people check in by tapping their name instead of scanning. Each kiosk can override this.">
          <select name="search_mode" defaultValue={s.search_mode} className={inputCls}>
            <option value="pin">On, with their 4-digit PIN</option>
            <option value="on">On, no PIN</option>
            <option value="off">Off (QR code only)</option>
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
          <input type="checkbox" name="search_needs_mentor" defaultChecked={s.search_needs_mentor} className={box} />
          Only while a mentor or Lead is checked in
        </label>
        {num("qr_seconds", "QR code changes every (seconds)", 15, 120, "Shorter makes a photo of the code useless sooner.")}
        <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
          <input type="checkbox" name="student_kiosk_only" defaultChecked={s.student_kiosk_only} className={box} />
          Students must check in at the kiosk (the app button only works for them with an &quot;online&quot; notice)
        </label>
      </section>

      <section className={`${panel} grid gap-4 sm:grid-cols-2`}>
        <h2 className={`${sectionTitle} sm:col-span-2`}>Meeting check-in</h2>
        <p className={`text-sm sm:col-span-2 ${muted}`}>
          During a meeting window the button says Check in and the time counts toward that meeting. Outside it, people track hours,
          write a short note, and a student lead, mentor or Lead approves them.
        </p>
        {num("checkin_before_minutes", "Check-in opens this many minutes before a meeting", 0, 180)}
        {num("student_cutoff_minutes", "Students can check in until this many minutes before it ends", 0, 60, "Later than that, they ask for the time with Fix a time.")}
        <Field label="Photo with tracked hours">
          <select name="track_photo" defaultValue={s.track_photo} className={inputCls}>
            <option value="optional">Optional</option>
            <option value="required">Required</option>
            <option value="off">Off</option>
          </select>
        </Field>
      </section>

      <section className={`${panel} grid gap-4 sm:grid-cols-2`}>
        <h2 className={`${sectionTitle} sm:col-span-2`}>Auto check-in and check-out</h2>
        <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
          <input type="checkbox" name="auto_scan" defaultChecked={s.auto_scan} className={`${box} mt-0.5 shrink-0`} />
          Let members be checked in and out just by scanning the QR code
        </label>
        <p className={`text-sm sm:col-span-2 ${muted}`}>
          Each member can turn it off for themselves in My hours or My settings. Outside these times, a scan shows the usual buttons.
          Once a meeting has ended, a scan checks out anyone still checked in to it, whatever they chose.
        </p>
        {num("auto_in_before", "Auto check-in: minutes before the meeting starts", 0, 180, "Never earlier than check-in opens (above).")}
        {num("auto_in_after", "Auto check-in: minutes after it starts", 0, 180)}
        {num("auto_out_before", "Auto check-out: minutes before it ends", 0, 180)}
      </section>

      <section className={`${panel} grid gap-4 sm:grid-cols-2`}>
        <h2 className={`${sectionTitle} sm:col-span-2`}>Hours</h2>
        <Field label="Show hours as">
          <select name="hours_format" defaultValue={s.hours_format === "hm" ? "hm" : "decimal"} className={inputCls}>
            <option value="decimal">Decimal hours (12.25 h)</option>
            <option value="hm">Hours and minutes (12h 15m)</option>
          </select>
        </Field>
        <Field label="Decimal places (for decimal hours)">
          <select name="hours_decimals" defaultValue={s.hours_format === "hm" ? "2" : s.hours_format.slice(1)} className={inputCls}>
            <option value="0">0 (12 h)</option>
            <option value="1">1 (12.3 h)</option>
            <option value="2">2 (12.25 h)</option>
            <option value="3">3 (12.250 h)</option>
          </select>
        </Field>
        <Field label="Online hours count as">
          <select name="online_rate" defaultValue={String(s.online_rate)} className={inputCls}>
            <option value="1">Full hours</option><option value="0.5">Half hours</option><option value="0">Not counted</option>
          </select>
        </Field>
        {num("auto_close_hours", "Forgot to check out: close after (hours)", 1, 12, "Used when the session didn't overlap a meeting. Otherwise it closes at the meeting's end.")}
        {num("max_session_hours", "Longest allowed session (hours)", 2, 24)}
        {num("fix_days", "People can fix times up to (days back)", 1, 60)}
        {num("auto_approve_minutes", "Approve fixes of this many minutes or less automatically", 0, 60, "0 means every fix needs a person.")}
      </section>

      <section className={panel}>
        <h2 className={sectionTitle}>Meetings</h2>
        <p className={`mt-1 text-sm ${muted}`}>Calendar categories that count as team meetings. They drive away notices, fix suggestions, the nightly close and the meeting table in Metrics.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {categories.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
              <input type="checkbox" name="meeting_categories" value={c.id} defaultChecked={s.meeting_categories.includes(c.id)} className={box} /> {c.name}
            </label>
          ))}
        </div>
      </section>

      {state.error && <p className="text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && <p className="text-sm text-[color:var(--p-text)]">{state.message}</p>}
      <button type="submit" disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save settings"}</button>
    </form>
  );
}

export function Seasons({ seasons }: { seasons: Season[] }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(addSeason, {});
  const [busy, start] = useTransition();
  return (
    <section className={panel}>
      <h2 className={sectionTitle}>Leaderboard start dates</h2>
      <p className={`mt-1 text-sm ${muted}`}>The leaderboard counts from the start of the current season. Add a new one to start fresh; old seasons stay pickable.</p>
      <ul className="mt-3 space-y-1 text-sm">
        {seasons.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-2 text-[color:var(--p-text)]">
            <span><b>{x.name}</b> <span className={muted}>{x.starts_on} → {x.ends_on ?? "open"}</span></span>
            <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Delete ${x.name}? Hours are not deleted.`)) start(async () => { await deleteSeason(x.id); }); }}
              className={`text-xs underline ${muted}`}>Delete</button>
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <Field label="Name"><input name="name" required placeholder="2027 season" className={inputCls} /></Field>
        <Field label="Starts"><input type="date" name="starts_on" required className={inputCls} /></Field>
        <Field label="Ends (optional)"><input type="date" name="ends_on" className={inputCls} /></Field>
        <button type="submit" disabled={pending} className={btnSmall}>Add</button>
      </form>
      {state.error && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{state.error}</p>}
    </section>
  );
}
