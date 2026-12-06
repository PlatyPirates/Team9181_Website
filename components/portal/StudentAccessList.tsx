"use client";
import { useMemo, useState, useTransition } from "react";
import { inputBase, muted, faint } from "@/app/portal/sponsors/_components/ui";

export interface StudentAccessItem {
  id: string;
  name: string;
  title: string;
  pending: boolean;
  on: boolean;
  personal: boolean;
  grantedBy: string | null;
  grantedAt: string | null;
}

/** Students with an on/off switch for one app. The action does the saving. */
export default function StudentAccessList({ appName, students, action }: {
  appName: string;
  students: StudentAccessItem[];
  action: (userId: string, on: boolean) => Promise<{ error?: string; ok?: boolean }>;
}) {
  const [rows, setRows] = useState(students);
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [, start] = useTransition();

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (!onlyOn || r.on) && (!needle || r.name.toLowerCase().includes(needle)));
  }, [rows, q, onlyOn]);
  const count = rows.filter((r) => r.on).length;

  const toggle = (r: StudentAccessItem) => {
    const on = !r.on;
    setBusy(r.id);
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, on } : x)));
    start(async () => {
      const res = await action(r.id, on);
      setBusy(null);
      if (res.error) {
        setRows((all) => all.map((x) => (x.id === r.id ? { ...x, on: !on } : x)));
        setMsg({ text: res.error, bad: true });
      } else {
        setMsg({ text: on ? `${r.name} can open ${appName} now.` : `${r.name} can no longer open ${appName}.` });
      }
    });
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a student"
          aria-label="Find a student" className={`${inputBase} max-w-xs`} />
        <label className={`flex items-center gap-2 text-sm ${muted}`}>
          <input type="checkbox" checked={onlyOn} onChange={(e) => setOnlyOn(e.target.checked)} />
          Only students with access
        </label>
        <span className={`ml-auto text-sm ${muted}`}>{count} of {rows.length} have access</span>
      </div>
      <div className="portal-surface overflow-hidden rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        {shown.length === 0 ? (
          <p className={`px-4 py-6 text-sm ${muted}`}>{rows.length ? "No students match." : "No students yet."}</p>
        ) : (
          <ul className="divide-y divide-[color:var(--p-border)]">
            {shown.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[color:var(--p-text)]">
                    {r.name}
                    {r.pending && <span className={`ml-2 text-xs ${faint}`}>(pending approval)</span>}
                  </div>
                  <div className={`text-xs ${faint}`}>
                    {r.title}
                    {r.on && r.personal && r.grantedBy && ` · turned on by ${r.grantedBy}${r.grantedAt ? ` on ${new Date(r.grantedAt).toLocaleDateString()}` : ""}`}
                    {r.on && !r.personal && " · on for all students in this role"}
                  </div>
                </div>
                <button type="button" role="switch" aria-checked={r.on} aria-label={`${appName} access for ${r.name}`}
                  disabled={busy === r.id} onClick={() => toggle(r)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                    r.on ? "bg-[color:var(--p-cta-bg)]" : "bg-[color:var(--p-border-strong)]"}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${r.on ? "left-[22px]" : "left-0.5"}`} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {msg && <p role="status" className={`mt-3 text-sm ${msg.bad ? "text-[#b91c1c]" : muted}`}>{msg.text}</p>}
    </div>
  );
}
