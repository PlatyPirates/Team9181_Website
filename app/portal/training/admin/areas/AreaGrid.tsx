"use client";
import { useState, useTransition } from "react";
import { setAreaGrant } from "../../actions";
import { faint, inputBase, muted } from "@/app/portal/sponsors/_components/ui";

export interface AreaPerson { id: string; name: string; roleLabel: string; own: string[]; extra: string[] }

export default function AreaGrid({ people, areas }: { people: AreaPerson[]; areas: { value: string; label: string }[] }) {
  const [extra, setExtra] = useState(() => new Set(people.flatMap((p) => p.extra.map((a) => `${p.id}:${a}`))));
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [, start] = useTransition();
  const toggle = (id: string, area: string) => {
    const k = `${id}:${area}`;
    const on = !extra.has(k);
    setExtra((s) => { const n = new Set(s); if (on) n.add(k); else n.delete(k); return n; });
    start(async () => {
      const r = await setAreaGrant(id, area, on);
      if (r.error) {
        setExtra((s) => { const n = new Set(s); if (on) n.delete(k); else n.add(k); return n; });
        setMsg({ text: r.error, bad: true });
      } else setMsg({ text: "Saved." });
    });
  };
  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone" className={`${inputBase} mb-3 min-w-[220px]`} aria-label="Find someone" />
      <div className="portal-surface overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-[color:var(--p-border-strong)]">
              <th className="sticky left-0 z-10 bg-[color:var(--p-surface)] px-3 py-2 text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">Person</th>
              {areas.map((a) => <th key={a.value} className="px-1 py-2 text-center font-mono text-[0.6rem] uppercase tracking-[0.06em] text-[color:var(--p-accent)]">{a.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="border-b border-[color:var(--p-border)]">
                <td className="sticky left-0 z-10 bg-[color:var(--p-surface)] px-3 py-2">
                  <b className="block text-[color:var(--p-text)]">{p.name}</b>
                  <span className={`text-xs ${muted}`}>{p.roleLabel}</span>
                </td>
                {areas.map((a) => (
                  <td key={a.value} className="px-1 py-2 text-center">
                    {p.own.includes(a.value) ? (
                      <span className={`text-xs ${faint}`} title="From their role or subteam">✓ role</span>
                    ) : (
                      <input type="checkbox" checked={extra.has(`${p.id}:${a.value}`)} onChange={() => toggle(p.id, a.value)} aria-label={`${p.name}: ${a.label}`} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.bad ? "text-[color:var(--p-error-text)]" : muted}`} role="status">{msg.text}</p>}
    </div>
  );
}
