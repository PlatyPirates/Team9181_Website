"use client";
import { useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { savePhone, type PrefsState } from "@/app/portal/recruiting/actions";

const btn = "portal-surface whitespace-nowrap rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3.5 py-2 text-[13px] font-bold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60";
const cta = "whitespace-nowrap rounded-xl bg-[color:var(--p-cta-bg)] px-3.5 py-[9px] text-[13px] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
const link = "cursor-pointer font-semibold text-[color:var(--p-accent)] hover:underline";
const okText = "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]";

/** Phone alerts through the free ntfy app: one topic, used by every app. */
export default function PhoneSetup({ on, topic, suggested }: { on: boolean; topic: string | null; suggested: string }) {
  const ready = on && !!topic;
  const [state, submit, pending] = useKeptActionState<PrefsState, FormData>(savePhone, {});
  const [value, setValue] = useState(topic ?? suggested);
  const [last, setLast] = useState(topic);
  if (topic !== last) { setLast(topic); if (topic) setValue(topic); }
  const [help, setHelp] = useState<boolean | null>(null);
  const steps = help ?? !ready;
  const changed = value !== topic;
  return (
    <form id="phone" onSubmit={submit} className="scroll-mt-24 text-sm">
      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--t-muted)]">Phone</span>
        <span className={`text-[13px] font-semibold ${ready ? okText : "text-[color:var(--t-muted)]"}`}>{ready ? "✓ Set up" : "Not set up yet"}</span>
      </div>
      {steps && (
        <ol className="!mb-0 !mt-2 list-decimal space-y-1 pl-5 text-[color:var(--t-muted)]">
          <li>Install the free <b>ntfy</b> app from the App Store or Google Play.</li>
          <li>In it, tap <b>+</b> and subscribe to the topic below, exactly as written.</li>
          <li>Press <b>{ready ? "Send test" : "Turn on and send test"}</b>. Your phone should buzz within a few seconds.</li>
        </ol>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input name="ntfy_topic" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Phone alert topic" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={64}
          className="min-w-0 flex-[1_1_12rem] rounded-[9px] border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-3 py-2 font-mono text-[13px] text-[color:var(--p-text)]" />
        {ready && changed && <button name="intent" value="save" disabled={pending} className={cta}>Save</button>}
        <button name="intent" value="test" disabled={pending} className={ready ? btn : cta}>{pending ? "Working…" : ready ? "Send test" : "Turn on and send test"}</button>
      </div>
      <p className="!mb-0 !mt-1.5 text-[12.5px] text-[color:var(--t-muted)]">
        Used by every app, unless you give one its own topic in Settings. Anyone who knows the topic can read your alerts, so keep it hard to guess.{" "}
        {ready && <><button type="button" onClick={() => setHelp(!steps)} className={link}>{steps ? "Hide the steps" : "How to set up the ntfy app"}</button>{" · "}
          <button name="intent" value="off" disabled={pending} className={link}>Turn off</button></>}
      </p>
      {state.error && <p role="alert" className="!mb-0 mt-1 text-[color:var(--p-error-text)]">{state.error}</p>}
      {state.ok && !pending && <p role="status" className={`!mb-0 mt-1 font-semibold ${okText}`}>{state.ok}</p>}
    </form>
  );
}
