"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";

export const okText = "text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]";

/** On/off switch. Green when on, like the mockups. */
export function Switch({ on, onChange, label, disabled, title }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} title={title} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative inline-block h-[22px] w-[38px] shrink-0 cursor-pointer rounded-full align-middle transition-colors after:absolute after:left-[2px] after:top-[2px] after:size-[18px] after:rounded-full after:bg-white after:transition-transform motion-reduce:after:transition-none disabled:cursor-not-allowed disabled:opacity-40 ${
        on ? "bg-[#15803d] after:translate-x-4" : "bg-[#a8987a]"}`} />
  );
}

export function Mark({ msg }: { msg: { text: string; bad?: boolean } | null }) {
  return <span role={msg?.bad ? "alert" : "status"} className={`text-[13px] font-semibold ${msg?.bad ? "text-[color:var(--p-error-text)]" : okText}`}>{msg?.text}</span>;
}

/**
 * A value that saves as it changes: shows the new one right away, "✓ Saved" after, and goes back if the save is refused.
 * "✓ Saved" goes away after 3 seconds (it sits where a link was); an error stays until the next change.
 * Follows a change made somewhere else once nothing here is still saving.
 */
export function useSaved<T>(from: T, save: (next: T) => Promise<{ error?: string }>) {
  const [value, setValue] = useState(from);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!msg || msg.bad) return;
    const t = setTimeout(() => setMsg(null), 3000);
    return () => clearTimeout(t);
  }, [msg]);
  const key = JSON.stringify(from);
  const [last, setLast] = useState(key);
  if (!pending && key !== last) { setLast(key); setValue(from); }
  const put = (next: T) => {
    const before = value;
    setValue(next);
    setMsg(null);
    start(async () => {
      let r: { error?: string };
      try { r = await save(next); } catch { r = { error: "Couldn't save. Check your connection and try again." }; }
      if (r.error) { setValue(before); setMsg({ text: r.error, bad: true }); } else setMsg({ text: "✓ Saved" });
    });
  };
  return { value, put, msg };
}

/** One line in a card on My settings: a name, a short note, and the control. */
export function Line({ label, hint, children, stack }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; stack?: boolean }) {
  return (
    <div className={`border-t border-[color:var(--t-row-line)] py-2.5 ${stack ? "grid gap-2" : "flex flex-wrap items-center justify-between gap-x-4 gap-y-2"}`}>
      <span className="min-w-0 flex-[1_1_10rem] text-[14.5px]">{label}{hint && <span className="block text-[12.5px] text-[color:var(--t-muted)]">{hint}</span>}</span>
      {children}
    </div>
  );
}
