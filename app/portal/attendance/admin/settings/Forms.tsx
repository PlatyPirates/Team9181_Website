"use client";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { CLOSE_TIMES, type Celebrate, type Settings } from "@/lib/attendance";
import { celebrate } from "@/lib/celebrate";
import { saveSettings, type ActionState } from "../../actions";
import { Field, btnCta, inputCls, muted, panel, sectionTitle } from "../../_components/kit";

const box = "size-4 accent-[color:var(--p-cta-bg)]";

export function SettingsForm({ s, categories }: { s: Settings; categories: { id: string; name: string }[] }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveSettings, {});
  const num = (name: keyof Settings, label: string, min: number, max: number, hint?: string) => (
    <Field label={label} hint={hint}><input type="number" name={name} min={min} max={max} required defaultValue={String(s[name])} className={inputCls} /></Field>
  );
  /** Shows the look picked in the form, saved or not. */
  const preview = (what: "in" | "out") => (e: React.MouseEvent<HTMLButtonElement>) => {
    const style = new FormData(e.currentTarget.form!).get("celebrate") as Celebrate;
    celebrate([{ what, names: [], at: new Date().toISOString(), note: what === "in" ? "Team meeting" : "2h 15m on deck", auto: true }], style === "off" ? "fun" : style);
  };
  const small = "rounded-lg border border-[color:var(--p-border-strong)] px-3 py-2 text-sm font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]";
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

      <section className={`${panel} space-y-4`}>
        <h2 className={sectionTitle}>Check-in and check-out screen</h2>
        <p className={`text-sm ${muted}`}>
          A big screen for 3 seconds when someone checks in or out, on their phone and on the kiosk they scanned. Tracking hours outside a meeting never shows it.
        </p>
        <Field label="Style">
          <select name="celebrate" defaultValue={s.celebrate} className={inputCls}>
            <option value="fun">Fun (waving platypus, confetti)</option>
            <option value="medium">Medium (animated check mark, a few gold sparks)</option>
            <option value="minimal">Minimal (a plain check mark)</option>
            <option value="off">Off (just a line of text)</option>
          </select>
        </Field>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small} onClick={preview("in")}>Preview check-in</button>
          <button type="button" className={small} onClick={preview("out")}>Preview check-out</button>
        </div>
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
        {num("max_session_hours", "Longest allowed session (hours)", 2, 24)}
        {num("fix_days", "People can fix times up to (days back)", 1, 60)}
        {num("auto_approve_minutes", "Approve fixes of this many minutes or less automatically", 0, 60, "0 means every fix needs a person.")}
      </section>

      <section className={`${panel} grid gap-4 sm:grid-cols-2`}>
        <h2 className={`${sectionTitle} sm:col-span-2`}>Forgotten check-outs</h2>
        <p className={`text-sm sm:col-span-2 ${muted}`}>
          Anyone still checked in or tracking hours at this time is checked out and told about it, so they can fix the time.
        </p>
        <Field label="Students: check out at">
          <select name="close_students" defaultValue={String(s.close_students)} className={inputCls}>
            {CLOSE_TIMES.map((t) => <option key={t.at} value={t.at}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Mentors and other adults: check out at" hint="Off means their hours run until they stop them.">
          <select name="close_adults" defaultValue={s.close_adults == null ? "off" : String(s.close_adults)} className={inputCls}>
            {CLOSE_TIMES.map((t) => <option key={t.at} value={t.at}>{t.label}</option>)}
            <option value="off">Off</option>
          </select>
        </Field>
        {num("auto_close_hours", "Most hours to count when someone forgot", 1, 12, "Used when the session didn't overlap a meeting. Otherwise it ends at the meeting's end.")}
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
