"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBudget } from "../actions";
import { btnCta, btnSmall, errorBox, inputBase, muted } from "@/app/portal/sponsors/_components/ui";

export interface EditRow {
  id: string; parentId: string | null; label: string; depth: number; direction: "in" | "out"; color: string;
  budget: number | null; lastBudget: number | null; lastActual: number; actual: number;
}

const fmt = (n: number | null | undefined) => (n == null ? "" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n));
const parse = (s: string) => {
  const t = s.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
};

export default function BudgetEditor({ season, lastSeason, rows, canEdit }: { season: string; lastSeason: string; rows: EditRow[]; canEdit: boolean }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.budget != null ? String(r.budget) : ""])));
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const kids = useMemo(() => {
    const m = new Map<string | null, EditRow[]>();
    for (const r of rows) m.set(r.parentId, [...(m.get(r.parentId) ?? []), r]);
    return m;
  }, [rows]);
  // A row's effective budget: its own number, or the sum of its children's.
  const effective = (id: string): number | null => {
    const own = parse(vals[id] ?? "");
    if (own != null && !Number.isNaN(own)) return own;
    const ch = kids.get(id) ?? [];
    const sub = ch.map((c) => effective(c.id)).filter((v): v is number => v != null);
    return sub.length ? sub.reduce((s, v) => s + v, 0) : null;
  };
  const total = (dir: "in" | "out") => rows.filter((r) => r.depth === 0 && r.direction === dir).reduce((s, r) => s + (effective(r.id) ?? 0), 0);
  const fill = (from: "budget" | "actual") => {
    setVals(Object.fromEntries(rows.map((r) => {
      // Only fill the deepest level that has numbers, so group totals still add up.
      const v = from === "budget" ? r.lastBudget : r.lastActual;
      const childHas = (kids.get(r.id) ?? []).some((c) => (from === "budget" ? c.lastBudget : c.lastActual));
      return [r.id, v && !childHas ? String(Math.round(v)) : ""];
    })));
    setMsg({ text: `Filled from ${from === "budget" ? "last season's budget" : "last season's actuals"}. Adjust, then Save.` });
  };
  const save = () => {
    const bad = rows.find((r) => Number.isNaN(parse(vals[r.id] ?? "")));
    if (bad) { setMsg({ text: `“${bad.label}” isn't a number.`, bad: true }); return; }
    start(async () => {
      const r = await saveBudget(season, rows.map((row) => ({ categoryId: row.id, amount: parse(vals[row.id] ?? "") })));
      setMsg(r.error ? { text: r.error, bad: true } : { text: "Budget saved." });
      if (!r.error) router.refresh();
    });
  };
  const net = total("in") - total("out");
  const table = (dir: "in" | "out") => (
    <table className="w-full min-w-[760px] text-sm">
      <thead>
        <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
          <th className="px-3 py-2">{dir === "in" ? "Money in" : "Spending"}</th>
          <th className="px-3 py-2 text-right">{lastSeason} budget</th>
          <th className="px-3 py-2 text-right">{lastSeason} actual</th>
          <th className="px-3 py-2 text-right">{season} budget</th>
          <th className="px-3 py-2 text-right">{season} so far</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[color:var(--p-border)]">
        {rows.filter((r) => r.direction === dir).map((r) => {
          const own = vals[r.id] ?? "";
          const eff = effective(r.id);
          const hasKids = (kids.get(r.id) ?? []).length > 0;
          const over = eff != null && dir === "out" && r.actual > eff;
          return (
            <tr key={r.id} className={r.depth === 0 ? "bg-[color:var(--p-hint-bg)]/40" : ""}>
              <td className="px-3 py-1.5" style={{ paddingLeft: 12 + r.depth * 22 }}>
                <span className="inline-flex items-center gap-2">
                  <span className="inline-block size-2.5 rounded-sm" style={{ background: r.color }} aria-hidden />
                  <span className={r.depth === 0 ? "font-semibold" : ""}>{r.label}</span>
                </span>
              </td>
              <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${muted}`}>{fmt(r.lastBudget)}</td>
              <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${muted}`}>{r.lastActual ? fmt(r.lastActual) : ""}</td>
              <td className="px-3 py-1.5 text-right">
                {canEdit ? (
                  <input aria-label={`${r.label} budget`} inputMode="decimal" value={own}
                    placeholder={hasKids && eff != null && own === "" ? `${fmt(eff)} (sum)` : ""}
                    onChange={(e) => setVals({ ...vals, [r.id]: e.target.value })}
                    className={`${inputBase} w-32 text-right font-mono`} />
                ) : (
                  <span className="font-mono tabular-nums">{fmt(eff)}</span>
                )}
              </td>
              <td className={`px-3 py-1.5 text-right font-mono tabular-nums ${over ? "font-bold text-[color:var(--p-error-text)]" : ""}`}>{r.actual ? fmt(r.actual) : ""}</td>
            </tr>
          );
        })}
        <tr className="border-t-2 border-[color:var(--p-border-strong)] font-semibold">
          <td className="px-3 py-2">Total {dir === "in" ? "money in" : "spending"}</td>
          <td className="px-3 py-2 text-right font-mono">{fmt(rows.filter((r) => r.depth === 0 && r.direction === dir).reduce((s, r) => s + (r.lastBudget ?? 0), 0))}</td>
          <td className="px-3 py-2 text-right font-mono">{fmt(rows.filter((r) => r.depth === 0 && r.direction === dir).reduce((s, r) => s + r.lastActual, 0))}</td>
          <td className="px-3 py-2 text-right font-mono">{fmt(total(dir))}</td>
          <td className="px-3 py-2 text-right font-mono">{fmt(rows.filter((r) => r.depth === 0 && r.direction === dir).reduce((s, r) => s + r.actual, 0))}</td>
        </tr>
      </tbody>
    </table>
  );
  return (
    <div>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSmall} onClick={() => fill("budget")}>Copy {lastSeason} budget</button>
          <button type="button" className={btnSmall} onClick={() => fill("actual")}>Start from {lastSeason} actuals</button>
          <span className={`text-xs ${muted}`}>Fill a group, or fill its categories and leave the group empty to use their sum.</span>
        </div>
      )}
      <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">{table("in")}</div>
      <div className="portal-surface mt-4 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">{table("out")}</div>
      <p className={`mt-3 text-sm font-semibold ${net < 0 ? "text-[color:var(--p-error-text)]" : ""}`}>
        Planned {net < 0 ? "shortfall" : "surplus"}: {fmt(Math.abs(net))}
      </p>
      {msg && <p className={msg.bad ? `${errorBox} mt-3` : `mt-3 text-sm ${muted}`} role="status">{msg.text}</p>}
      {canEdit && (
        <div className="sticky bottom-3 mt-4">
          <button type="button" className={btnCta} onClick={save} disabled={pending}>{pending ? "Saving…" : "Save budget"}</button>
        </div>
      )}
    </div>
  );
}
