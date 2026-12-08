// Shared look for the Attendance pages (same tokens and pieces as the other portal apps).
export * from "@/app/portal/sponsors/_components/ui";

export function Pill({ children, tone = "info" }: { children: React.ReactNode; tone?: "ok" | "bad" | "warn" | "info" }) {
  const c = { ok: "#15803d", bad: "#b91c1c", warn: "#b45309", info: "#4338ca" }[tone];
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.1em]"
      style={{ background: `${c}1f`, color: c }}>
      <span className="[[data-portal-theme=dark]_&]:brightness-150">{children}</span>
    </span>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4">
      <div className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]">{label}</div>
      <div className="mt-1 font-display text-3xl font-extrabold tabular-nums text-[color:var(--p-text)]">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-[color:var(--p-text-faint)]">{sub}</div>}
    </div>
  );
}

export const table = "w-full border-collapse text-sm";
export const th = "border-b border-[color:var(--p-border)] px-2 py-2 text-left font-mono text-[0.62rem] font-normal uppercase tracking-[0.12em] text-[color:var(--p-text-muted)]";
export const td = "border-b border-[color:var(--p-border)] px-2 py-2 align-top text-[color:var(--p-text)]";

/** Pills of links for picking a range or view (server-rendered, plain links). */
export function Choices({ items, active }: { items: { key: string; label: string; href: string }[]; active: string }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[color:var(--p-border)] p-1">
      {items.map((i) => (
        <a key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined}
          className={`rounded px-2.5 py-1 text-sm no-underline ${i.key === active ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"}`}>
          {i.label}
        </a>
      ))}
    </div>
  );
}
