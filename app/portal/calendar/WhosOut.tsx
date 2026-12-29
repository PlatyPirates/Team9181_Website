"use client";
// Who's out and who's coming, drawn on the calendar in one of three looks (lib/calendar/attendance.ts). Styles: .out-* in globals.css.
import type { CSSProperties, ReactNode } from "react";
import { SIDES, type Attendance, type DayOut, type Entry, type OutLook, type Person, type Status, type Summary } from "@/lib/calendar/attendance";
import { NAME_STYLES, nameIn, pickNameStyle, useNameStyle, type NameStyle } from "./names";
import { muted } from "./styles";

const ICON = { yes: "m5 12.5 4.5 4.5L19 7.5", no: "M6.5 6.5l11 11M17.5 6.5l-11 11", part: "M12 7v5.2l3.4 2" } as const;

/** ✓ coming, ✕ out, ? not sure, clock for part of it. Hollow while it's only assumed. */
export function StatusIcon({ status, size = 18 }: { status: Pick<Status, "is" | "sure">; size?: number }) {
  return (
    <span className="out-icon" data-is={status.is} data-sure={status.sure || status.is !== "yes"} style={{ width: size, height: size }} aria-hidden>
      {status.is === "maybe"
        ? <b style={{ fontSize: size * 0.72 }}>?</b>
        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[status.is]} /></svg>}
    </span>
  );
}

export const STATUS_TEXT: Record<Status["is"], string> = { yes: "coming", no: "out", maybe: "not sure yet", part: "there for part of it" };

export const Initials = ({ p, size }: { p: Person; size: number }) => (
  <span className="out-dot" style={{ "--h": p.hue, width: size, height: size, fontSize: Math.max(6, size * 0.44) } as CSSProperties}>{p.initials}</span>
);

/** Under the date: who blocked out this day. */
export function DayMarks({ att, day, look, narrow, prev, next }: { att: Attendance; day: string; look: OutLook; narrow: boolean; prev: string; next: string }) {
  const out = att.out(day);
  if (!out.length || look.style === "off") return null;
  if (look.style === "band") {
    return <span className="out-band" style={{ height: look.band[0], opacity: [0.5, 0.65, 0.8, 1][Math.min(out.length, 4) - 1], marginLeft: att.out(prev).length ? 0 : 3, marginRight: att.out(next).length ? -1 : 3 }} />;
  }
  if (look.style === "lines") {
    const all = att.lanes(day);
    const lanes = all.slice(0, narrow ? 5 : 8);
    const more = all.slice(lanes.length).filter(Boolean).length;
    return (
      <span className="out-lanes">
        {lanes.map((p, i) => (
          <span key={i} className={p ? "out-lane" : undefined} style={{ height: look.lines[0], ...(p ? { "--h": p.hue, marginLeft: p.from === day ? 3 : 0, marginRight: p.to === day ? 3 : -1 } as CSSProperties : {}) }} />
        ))}
        {more > 0 && <span className="out-more">+{more}</span>}
      </span>
    );
  }
  const size = look.initials[0];
  return (
    <span className="out-dots" style={{ height: size }}>
      {/* As many as fit: the rest wrap out of sight, and then a count says how many are out. */}
      <span className="out-dots-row" style={{ height: size }}>{out.map((p) => <Initials key={p.id} p={p} size={size} />)}</span>
      {out.length * (size + 2) > (narrow ? 44 : 110) && <span className="out-more" style={{ lineHeight: `${size}px` }}>{out.length}</span>}
    </span>
  );
}

/** On an event: how many are out, or who. */
export function EventMarks({ sum, look, blocked }: { sum: Summary; look: OutLook; /** People already shown under the date. */ blocked: Set<string> }) {
  if (look.style === "off" || !sum.out.length) return null;
  const n = sum.out.length;
  if (look.style === "band") return <span className="out-count" style={{ fontSize: look.band[1] }}>{n}<span className="out-count-word"> out</span></span>;
  if (look.style === "lines") return <span className="out-ticks" style={{ width: look.lines[1] }}>{sum.out.map((p) => <span key={p.id} style={{ "--h": p.hue } as CSSProperties} />)}</span>;
  const only = sum.out.filter((p) => !blocked.has(p.id));
  const size = look.initials[1];
  return only.length ? <span className="out-evdots">{only.slice(0, 3).map((p) => <Initials key={p.id} p={p} size={size} />)}{only.length > 3 && <span className="out-more">+{only.length - 3}</span>}</span> : null;
}

/** How names are shown, for every list of who's coming on this device. */
export function NamesPicker() {
  const style = useNameStyle();
  return (
    <label className={`flex items-center gap-1.5 text-xs ${muted}`}>
      Show
      <select value={style} onChange={(e) => pickNameStyle(e.target.value as NameStyle)} aria-label="How to show who's coming"
        className="min-w-0 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-1.5 py-1 text-xs font-semibold text-[color:var(--p-text)]">
        {NAME_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </label>
  );
}

/** A few people, in the picked style. Hover a name or a bubble for the full name. Spans only, so it can go in a button. */
export function Names({ list, why = false }: { list: Entry[]; /** Also why: out until 6 PM, and so on. */ why?: boolean }) {
  const style = useNameStyle();
  const because = (p: Entry) => (why && p.why ? ` (${p.why})` : "");
  // Why someone is late can't be read off a bubble, so those get their name too.
  if (style === "chips" || style === "bubbles") {
    return (
      <span className="who-set">
        {list.map((p) => style === "bubbles" && !because(p)
          ? <span key={p.id} title={p.name} className="who-dot"><span aria-hidden><Initials p={p} size={28} /></span><span className="sr-only">{p.name}</span></span>
          : <span key={p.id} title={p.name} className="who-chip"><span aria-hidden className="who-dot"><Initials p={p} size={20} /></span><span>{p.short}{because(p)}</span></span>)}
      </span>
    );
  }
  return <span className="block break-words leading-relaxed">{list.map((p, i) => <span key={p.id} title={p.name}>{i > 0 && ", "}{nameIn(p, style)}{because(p)}</span>)}</span>;
}

/** Who's coming: students, then mentors, then any parents who said they are. */
export function ComingNames({ list }: { list: Entry[] }) {
  const style = useNameStyle();
  const groups = SIDES.map((s) => ({ ...s, who: list.filter((p) => p.side === s.key) })).filter((g) => g.who.length > 0);
  const rest = list.filter((p) => !p.side);
  if (rest.length) groups.push({ key: "student", one: groups.length ? "other" : "coming", many: groups.length ? "others" : "coming", who: rest });
  if (style === "count") return <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">{groups.map((g) => <span key={g.many}><b>{g.who.length}</b> {g.who.length === 1 ? g.one : g.many}</span>)}</span>;
  return (
    <span className="grid gap-2 text-[13px] text-[color:var(--p-text)]">
      {groups.map((g) => <span key={g.many} className="block"><b className="mb-0.5 block text-xs">{g.who.length} {g.who.length === 1 ? g.one : g.many}</b><Names list={g.who} /></span>)}
    </span>
  );
}

export function PersonRow({ p, children }: { p: (Entry | DayOut) & { why: string; note?: string | null }; children?: ReactNode }) {
  const style = useNameStyle();
  return (
    <li className="flex min-w-0 items-center gap-2 text-[13px] leading-tight">
      <Initials p={p} size={24} />
      <span className="min-w-0 flex-1">
        <b title={p.name} className="font-semibold text-[color:var(--p-text)]">{nameIn(p, style)}</b>
        {p.why && <span className={`block text-xs ${muted}`}>{p.why}</span>}
        {p.note && <span className={`block text-xs italic ${muted}`}>{p.note}</span>}
      </span>
      {children}
    </li>
  );
}

export function Totals({ sum }: { sum: Summary }) {
  const here = sum.coming.length + sum.part.length;
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
      <span className="rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 text-[color:var(--p-text)]">{here} coming</span>
      {sum.out.length > 0 && <span className="out-pill">{sum.out.length} out</span>}
      {sum.maybe.length > 0 && <span className="rounded-full border border-[color:var(--p-border-strong)] px-2 py-0.5 text-[color:var(--p-text)]">{sum.maybe.length} not sure</span>}
    </span>
  );
}

/** Everyone, by answer. compact leaves the people who are coming as one line of names. */
export function PeopleLists({ sum, compact = false }: { sum: Summary; compact?: boolean }) {
  const group = (title: string, list: Entry[]) => list.length > 0 && (
    <div>
      <h4 className="font-[family-name:var(--font-body)]! mb-1.5 text-xs font-bold text-[color:var(--p-text)]">{title}</h4>
      <ul className={`grid gap-x-4 gap-y-2 ${compact ? "grid-cols-2" : "sm:grid-cols-2"}`}>{list.map((p) => <PersonRow key={p.id} p={p} />)}</ul>
    </div>
  );
  return (
    <div className="grid gap-3">
      {group(`${sum.out.length} out`, sum.out)}
      {group("Late, leaving early or online", sum.part)}
      {group("Not sure yet", sum.maybe)}
      {sum.coming.length > 0 && (
        <div>
          {!compact && <h4 className="font-[family-name:var(--font-body)]! mb-1.5 text-xs font-bold text-[color:var(--p-text)]">{sum.coming.length} coming</h4>}
          <ComingNames list={sum.coming} />
        </div>
      )}
    </div>
  );
}
