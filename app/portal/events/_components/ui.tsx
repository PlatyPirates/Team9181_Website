// Shared look for the Team Events pages (same tokens and pieces as the other portal apps).
import Link from "next/link";
import { STATUS_LABEL, STATUS_TONE, dateBadge, whenLabel, type EvtEvent, type EvtStatus, type EvtType } from "@/lib/events";
import { Pill } from "@/app/portal/attendance/_components/ui";

export * from "@/app/portal/attendance/_components/ui";

export function TypeChip({ type }: { type: Pick<EvtType, "name" | "color"> | null | undefined }) {
  if (!type) return null;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.1em]"
      style={{ background: `${type.color}1f`, color: type.color }}>
      <span className="size-1.5 rounded-full" style={{ background: type.color }} />
      <span className="[[data-portal-theme=dark]_&]:brightness-150">{type.name}</span>
    </span>
  );
}

export function StatusChip({ status }: { status: EvtStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Pill>;
}

export function DateBadge({ iso, color }: { iso: string; color?: string }) {
  const d = dateBadge(iso);
  return (
    <div className="flex w-14 shrink-0 flex-col items-center overflow-hidden rounded-lg border border-[color:var(--p-border)] bg-[color:var(--p-surface)] text-center">
      <div className="w-full py-0.5 font-mono text-[0.6rem] tracking-[0.12em] text-white" style={{ background: color ?? "#6b1e2a" }}>{d.mon}</div>
      <div className="font-display text-xl font-extrabold leading-7 text-[color:var(--p-text)]">{d.day}</div>
      <div className="pb-0.5 font-mono text-[0.55rem] uppercase text-[color:var(--p-text-faint)]">{d.dow}</div>
    </div>
  );
}

export function EventRow({ ev, type, note, href }: { ev: Pick<EvtEvent, "id" | "title" | "starts_at" | "ends_at" | "all_day" | "location" | "status">; type: EvtType | null | undefined; note?: React.ReactNode; href?: string }) {
  return (
    <Link href={href ?? `/portal/events/${ev.id}`}
      className="portal-surface flex min-w-0 items-center gap-3 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3 text-[color:var(--p-text)] no-underline hover:border-[color:var(--p-accent)]">
      <DateBadge iso={ev.starts_at} color={type?.color} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <TypeChip type={type} />
          {ev.status !== "open" && <StatusChip status={ev.status} />}
        </div>
        <div className="mt-1 truncate font-display text-lg font-bold">{ev.title}</div>
        <div className="truncate text-sm text-[color:var(--p-text-muted)]">{whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}{ev.location ? ` · ${ev.location}` : ""}</div>
        {note && <div className="mt-1 text-sm">{note}</div>}
      </div>
    </Link>
  );
}
