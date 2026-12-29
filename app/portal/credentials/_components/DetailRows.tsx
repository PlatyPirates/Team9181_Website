"use client";
import { DETAIL_IDEAS, type CredDetail } from "@/lib/credentials";
import { btnSmall, inputCls, labelCls, muted } from "@/app/portal/inventory/_components/ui";

/** Any other info about an account: as many names and values as it needs, each hidden or not. */
export function DetailRows({ rows, onChange }: { rows: CredDetail[]; onChange: (rows: CredDetail[]) => void }) {
  const put = (n: number, v: Partial<CredDetail>) => onChange(rows.map((r, i) => (i === n ? { ...r, ...v } : r)));
  const add = (label: string, hidden: boolean) => {
    const used = (l: string) => rows.some((r) => r.label.trim().toLowerCase() === l.toLowerCase());
    let name = label;
    for (let n = 2; label && used(name); n++) name = `${label} ${n}`;
    onChange([...rows, { label: name, value: "", hidden }]);
  };
  return (
    <fieldset className="min-w-0">
      <legend className={labelCls}>Other info</legend>
      <p className={`mb-2 mt-0.5 text-xs ${muted}`}>Anything else worth keeping: devices, passkeys, linked accounts, limits, API keys. Tick Hide for anything secret. It&apos;s encrypted then.</p>
      <ul className="grid gap-2">
        {rows.map((r, n) => (
          <li key={n} className="grid gap-1.5 rounded-lg border border-[color:var(--p-border)] p-2">
            <div className="flex items-center gap-2">
              <input aria-label={`Name of detail ${n + 1}`} maxLength={60} placeholder="Name" value={r.label} onChange={(e) => put(n, { label: e.target.value })} className={`${inputCls} min-w-0 flex-1 !py-1.5 text-sm font-semibold`} />
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[color:var(--p-text)]"><input type="checkbox" className="size-4" checked={r.hidden} onChange={(e) => put(n, { hidden: e.target.checked })} />Hide</label>
              <button type="button" aria-label={`Remove ${r.label || `detail ${n + 1}`}`} onClick={() => onChange(rows.filter((_, i) => i !== n))} className="grid size-8 shrink-0 place-items-center text-lg leading-none text-[color:var(--p-text-muted)] hover:text-[color:var(--p-text)]">×</button>
            </div>
            <textarea aria-label={r.label || `Detail ${n + 1}`} rows={Math.min(6, (r.value ?? "").split("\n").length)} maxLength={5000} spellCheck={false} autoCapitalize="none" value={r.value ?? ""} onChange={(e) => put(n, { value: e.target.value })} className={`${inputCls} resize-y !py-1.5 text-sm`} />
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {DETAIL_IDEAS.map((i) => <button key={i.label} type="button" className={btnSmall} onClick={() => add(i.label, i.hidden)}>+ {i.label}</button>)}
        <button type="button" className={btnSmall} onClick={() => add("", true)}>+ Something else</button>
      </div>
    </fieldset>
  );
}
