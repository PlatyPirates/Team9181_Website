"use client";
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { REMINDER_CHOICES } from "@/lib/calendar/reminder-choices";
import type { AlertColumn, TopicKey } from "@/lib/alerts";
import { appInfo } from "@/lib/settings";
import { saveAlert, saveDashTeam, saveJoinKinds, saveParentCopies, saveReminders, saveTaskKinds, saveTopic } from "../actions";
import { AppChip } from "./shell";
import { Mark, Switch, useSaved } from "./bits";

const cols = "md:grid md:grid-cols-[30px_minmax(0,1fr)_60px_60px_84px_104px] md:items-center md:gap-x-4";
const headCls = `hidden ${cols} border-b border-[color:var(--t-line)] px-[18px] py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--t-muted)]`;
export const HeadRow = () => <div className={headCls}><span /><span>App</span><span>Email</span><span>Phone</span><span>Own topic</span><span /></div>;
const linkBtn = "cursor-pointer font-semibold text-[color:var(--p-accent)] hover:underline";

interface Channels { email: boolean; push: boolean }
/** Phone alerts: the main topic (null until set up), this row's own topic while that's on, and the name it had last. */
export interface Phone { main: string | null; own: string | null; last: string | null }
const nameFor = (id: TopicKey, ph: Phone) => ph.own ?? ph.last ?? `${(ph.main ?? "").slice(0, 63 - id.length)}-${id}`;

/** The name of a row's own phone topic, with a test. Shown while its "Own topic" switch is on. */
function OwnTopic({ id, title, phone }: { id: TopicKey; title: string; phone: Phone }) {
  const name = nameFor(id, phone);
  const [value, setValue] = useState(name);
  const [last, setLast] = useState(name);
  if (name !== last) { setLast(name); setValue(name); }
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const save = () => {
    setMsg(null);
    start(async () => {
      try {
        const r = await saveTopic(id, value, true, true);
        setMsg(r.error ? { text: r.error, bad: true } : { text: "✓ Test sent, check your phone." });
      } catch { setMsg({ text: "Couldn't save. Check your connection and try again.", bad: true }); }
    });
  };
  const btn = "portal-surface whitespace-nowrap rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3 py-1.5 text-[13px] font-bold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60";
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="px-[14px] pb-4 text-[13px] md:pl-[64px] md:pr-[18px]">
      <p className="!mb-2 !mt-0 text-[color:var(--t-muted)]">
        Subscribe to this name in the ntfy app, or you won&apos;t get these alerts on your phone.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Phone topic for ${title}, ${id}`} required maxLength={64} autoCapitalize="none" autoCorrect="off" spellCheck={false}
          className="min-w-0 flex-[1_1_12rem] rounded-[9px] border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-3 py-1.5 font-mono text-[13px] text-[color:var(--p-text)]" />
        <button disabled={pending} className={btn}>{pending ? "Working…" : value === name ? "Send test" : "Save and send test"}</button>
      </div>
      <Mark msg={msg} />
    </form>
  );
}

/** One app's line: what it tells you about, and its email, phone and own topic switches. */
function Row({ id, app, what, value, onChange, phone: ph, msg, children }: {
  id: TopicKey; app: string; what: ReactNode; value: Channels; onChange: (v: Channels) => void; phone: Phone;
  msg: { text: string; bad?: boolean } | null; children?: ReactNode;
}) {
  const a = appInfo(app);
  const ready = ph.main !== null;
  const own = useSaved(ph.own !== null, (on) => saveTopic(id, nameFor(id, ph), on, false));
  const [topic, setTopic] = useState(false);
  const [recent, setRecent] = useState<"row" | "own">("row");
  const mark = recent === "own" ? own.msg : msg;
  const change = (v: Channels) => { setRecent("row"); onChange(v); };
  const naming = ready && own.value && topic;
  const phone = (
    <Switch on={ready && value.push} disabled={!ready} title={ready ? undefined : "Set up phone alerts at the top of this page first"}
      label={`${a.title}, ${id}: phone`} onChange={(push) => change({ ...value, push })} />
  );
  return (
    <div id={id} className={`scroll-mt-24 border-b border-[color:var(--t-row-line)] last:border-0 ${children || naming ? "bg-[color:var(--t-note)]" : ""}`}>
      <div className={`${cols} px-[14px] py-3 md:px-[18px]`}>
        <div className="flex min-w-0 items-start gap-3 md:contents">
          <AppChip app={app} />
          <div className="min-w-0"><b className="text-[15px] font-semibold">{a.title}</b><div className="text-[13px] leading-snug text-[color:var(--t-muted)]">{what}
            {ready && own.value && <>{" · "}<button type="button" aria-expanded={topic} aria-label={`Phone topic name for ${a.title}, ${id}`} onClick={() => setTopic(!topic)} className={linkBtn}>Topic name {topic ? "▴" : "▾"}</button></>}
          </div></div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 pl-[42px] text-[13px] md:mt-0 md:contents">
          <span className="flex items-center gap-2"><Switch on={value.email} label={`${a.title}, ${id}: email`} onChange={(email) => change({ ...value, email })} /><span className="md:hidden">Email</span></span>
          <span className="flex items-center gap-2">{phone}<span className="md:hidden">Phone</span></span>
          <span className="flex items-center gap-2">
            <Switch on={ready && own.value} disabled={!ready} title={ready ? "Send these to a phone topic of their own" : "Set up phone alerts at the top of this page first"}
              label={`${a.title}, ${id}: own phone topic`} onChange={(on) => { setRecent("own"); setTopic(on); own.put(on); }} />
            <span className="md:hidden">Own topic</span>
          </span>
          <span className="md:text-right">{mark ? <Mark msg={mark} /> : <Link href={a.href} className="hidden text-[13px] font-semibold text-[color:var(--p-accent)]! no-underline hover:underline! md:inline">Open app →</Link>}</span>
        </div>
      </div>
      {children}
      {naming && <OwnTopic id={id} title={a.title} phone={ph} />}
    </div>
  );
}

export function AlertRow({ id, app, what, email, push, value, phone }: { id: TopicKey; app: string; what: ReactNode; email: AlertColumn; push: AlertColumn; value: Channels; phone: Phone }) {
  const s = useSaved(value, (v) => saveAlert(email, push, v));
  return <Row id={id} app={app} what={what} value={s.value} onChange={s.put} msg={s.msg} phone={phone} />;
}

export function ReminderRow({ value, phone }: { value: Channels & { minutes: number }; phone: Phone }) {
  const s = useSaved(value, saveReminders);
  return (
    <Row id="reminders" app="calendar" phone={phone} msg={s.msg} value={s.value} onChange={(v) => s.put({ ...s.value, ...v })}
      what={<>Event reminders,{" "}
        <select aria-label="When to remind me" value={s.value.minutes} onChange={(e) => s.put({ ...s.value, minutes: Number(e.target.value) })}
          className="max-w-full cursor-pointer rounded border-0 bg-transparent py-0.5 font-semibold text-[color:var(--p-accent)]">
          {REMINDER_CHOICES.map((c) => <option key={c.minutes} value={c.minutes} className="bg-[color:var(--p-surface)] text-[color:var(--p-text)]">{c.label}</option>)}
        </select></>} />
  );
}

const SAVE = { tasks: saveTaskKinds, training: saveParentCopies, join: saveJoinKinds, dashboard: saveDashTeam };

/** An app where you can also pick which kinds of alert you want. The kinds open under it. */
export function KindsRow({ id, app, what, email, push, value, phone, kinds, on, save }: {
  id: TopicKey; app: string; what?: string; email: AlertColumn; push: AlertColumn; value: Channels; phone: Phone;
  kinds: { key: string; label: string }[]; on: string[]; save: keyof typeof SAVE;
}) {
  const s = useSaved(value, (v) => saveAlert(email, push, v));
  const k = useSaved(on, SAVE[save]);
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<"row" | "kinds">("row");
  return (
    <Row id={id} app={app} value={s.value} phone={phone} msg={recent === "row" ? s.msg : k.msg} onChange={(v) => { setRecent("row"); s.put(v); }}
      what={<>{what ? `${what}. ` : ""}{kinds.length > 1 ? `${k.value.length} of ${kinds.length} kinds on` : ""}{" "}
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={linkBtn}>{open ? "Hide ▴" : kinds.length > 1 ? "Choose ▾" : "More ▾"}</button></>}>
      {open && (
        <div className="grid gap-x-6 gap-y-2 px-[18px] pb-4 pl-[56px] text-sm sm:grid-cols-2 md:pl-[64px]">
          {kinds.map((x) => (
            <label key={x.key} className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[color:var(--p-cta-bg)]" checked={k.value.includes(x.key)}
                onChange={(e) => { setRecent("kinds"); k.put(e.target.checked ? [...k.value, x.key] : k.value.filter((y) => y !== x.key)); }} />
              {x.label}
            </label>
          ))}
        </div>
      )}
    </Row>
  );
}
