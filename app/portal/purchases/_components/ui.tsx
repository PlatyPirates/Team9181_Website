// Shared look for the Purchases pages: same tokens and pieces as Finances and Grants & Sponsors.
import Link from "next/link";
import { COLUMN, PRIORITY, columnOf, isLate, money, ref, shortDate, type PurRequest } from "@/lib/purchases";

export * from "@/app/portal/sponsors/_components/ui";

export function StatusChip({ r }: { r: Pick<PurRequest, "status" | "pays" | "gift" | "overrun_pending" | "review_pending" | "edited_from"> }) {
  const c = COLUMN[columnOf(r)] ?? { label: r.status, color: "#64748b" };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[color:var(--p-text)]">
        <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
        {c.label}
      </span>
      {r.overrun_pending && <Flag tone="bad">{r.edited_from != null ? "Total changed" : "Over approved"}</Flag>}
      {r.review_pending && <Flag tone="warn">Emergency, to review</Flag>}
    </span>
  );
}

export function Flag({ children, tone }: { children: React.ReactNode; tone: "bad" | "warn" | "info" }) {
  const cls = tone === "bad"
    ? "bg-[#b91c1c]/12 text-[#b91c1c] [[data-portal-theme=dark]_&]:text-[#f19a9a]"
    : tone === "warn"
      ? "bg-[#b45309]/15 text-[#a15c07] [[data-portal-theme=dark]_&]:text-[#e9b35a]"
      : "bg-[color:var(--p-hint-bg)] text-[color:var(--p-accent)]";
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.08em] ${cls}`}>{children}</span>;
}

export function PriorityChip({ p }: { p: string | null }) {
  if (!p) return null;
  const x = PRIORITY[p];
  if (!x || p === "normal") return null;
  return <span className="whitespace-nowrap font-mono text-[0.62rem] font-bold uppercase tracking-[0.08em]" style={{ color: x.color }}>{x.label}</span>;
}

/** One request as a compact card (board columns, home lists). */
export function RequestCard({ r, vendor, who, fund, today }: { r: PurRequest; vendor?: string; who?: string; fund?: string | null; today: string }) {
  const late = isLate(r, today);
  return (
    <Link href={`/portal/purchases/${r.id}`}
      className="portal-surface block rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3 text-sm no-underline hover:border-[color:var(--p-border-strong)] in-data-[app-look=new]:rounded-xl in-data-[app-look=new]:border-[color:var(--t-line)] in-data-[app-look=new]:hover:border-[color:var(--p-accent)]">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono text-[0.62rem] text-[color:var(--p-text-faint)]">{ref(r.num)}</span>
        <span className="font-mono text-xs tabular-nums text-[color:var(--p-text)]">{money(Number(r.actual_total ?? r.approved_total ?? r.est_total))}</span>
      </div>
      <div className="mt-0.5 font-semibold leading-snug text-[color:var(--p-text)]">{r.title}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[color:var(--p-text-muted)]">
        {vendor && <span>{vendor}</span>}
        {who && <span>· {who}</span>}
        <PriorityChip p={r.priority} />
        {r.needed_by && <span className={late ? "font-semibold text-[color:var(--p-error-text)]" : ""}>{late ? "Late · " : "By "}{shortDate(r.needed_by)}</span>}
        {fund && <Flag tone="info">{fund}</Flag>}
        {r.pays === "person" && <Flag tone="info">{r.gift ? "Gift" : "Out of pocket"}</Flag>}
        {r.overrun_pending && <Flag tone="bad">{r.edited_from != null ? "Total changed" : "Over"}</Flag>}
        {r.review_pending && <Flag tone="warn">Emergency</Flag>}
      </div>
    </Link>
  );
}
