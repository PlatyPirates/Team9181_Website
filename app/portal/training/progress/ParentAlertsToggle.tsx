"use client";
import { useState } from "react";
import { setParentAlerts } from "../actions";

export default function ParentAlertsToggle({ on: on0 }: { on: boolean }) {
  const [on, setOn] = useState(on0);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <label className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[color:var(--p-text)]">
      <input type="checkbox" checked={on} onChange={async (e) => {
        const v = e.target.checked;
        setOn(v); setMsg(null);
        const r = await setParentAlerts(v);
        setMsg(r.error ?? "Saved");
      }} />
      Email me when my student gets new training or earns a badge
      {msg && <span className="text-xs text-[color:var(--p-text-muted)]">{msg}</span>}
    </label>
  );
}
