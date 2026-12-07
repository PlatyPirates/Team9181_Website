// Shared look for the Training pages (same tokens and pieces as the other portal apps).
import Link from "next/link";
import { areaColor, areaLabel, levelLabel, type ModuleRow, type ProgressRow } from "@/lib/training";

export * from "@/app/portal/sponsors/_components/ui";

export function AreaChip({ area }: { area: string }) {
  const c = areaColor(area);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.1em]"
      style={{ background: `${c}1f`, color: c }}>
      <span className="[[data-portal-theme=dark]_&]:brightness-150">{areaLabel(area)}</span>
    </span>
  );
}

/** Due date chip for an assignment. */
export function DueChip({ due, status, priority }: { due: string | null; status: string; priority?: string }) {
  if (status === "completed") return <Flag tone="info">Done</Flag>;
  if (!due) return priority === "recommended" ? <Flag tone="info">Recommended</Flag> : <Flag tone="info">No due date</Flag>;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86400000);
  const text = new Date(`${due}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (days < 0) return <Flag tone="bad">Overdue · {text}</Flag>;
  if (days <= 3) return <Flag tone="warn">Due {days === 0 ? "today" : days === 1 ? "tomorrow" : text}</Flag>;
  return <Flag tone="info">Due {text}</Flag>;
}

export function ProgressChip({ p, total }: { p?: ProgressRow | null; total?: number }) {
  if (!p) return <span className="font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-text-faint)]">Not started</span>;
  if (p.status === "completed") return <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]">✓ Completed</span>;
  if (p.status === "ready") return <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#1e40af] [[data-portal-theme=dark]_&]:text-[#93b4f5]">Waiting for sign-off</span>;
  const pct = total ? Math.round((p.sections_viewed.length / total) * 100) : null;
  return <span className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.1em] text-[#b45309] [[data-portal-theme=dark]_&]:text-[#e9b35a]">In progress{pct != null ? ` · ${Math.min(99, pct)}%` : ""}</span>;
}

export function ModuleCard({ m, p, cover, sections, href }: {
  m: ModuleRow; p?: ProgressRow | null; cover?: string | null; sections?: number; href?: string;
}) {
  return (
    <Link href={href ?? `/portal/training/m/${m.slug}`}
      className="portal-surface flex flex-col overflow-hidden rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] no-underline hover:border-[color:var(--p-border-strong)]">
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" className="aspect-[16/7] w-full object-cover" loading="lazy" />
      ) : (
        <div className="aspect-[16/7] w-full" style={{ background: `linear-gradient(135deg, ${areaColor(m.areas[0] ?? "general")}, ${areaColor(m.areas[1] ?? m.areas[0] ?? "general")}aa)` }} aria-hidden />
      )}
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex flex-wrap gap-1">{m.areas.map((a) => <AreaChip key={a} area={a} />)}</div>
        <div className="font-semibold leading-snug text-[color:var(--p-text)]">{m.title}</div>
        {m.summary && <p className="line-clamp-2 text-sm text-[color:var(--p-text-muted)]">{m.summary}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[color:var(--p-text-muted)]">
          <span>{levelLabel(m.level)}{m.est_minutes ? ` · ${m.est_minutes} min` : ""}</span>
          <ProgressChip p={p} total={sections} />
        </div>
      </div>
    </Link>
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
