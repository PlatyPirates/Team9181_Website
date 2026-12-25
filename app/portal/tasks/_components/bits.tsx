"use client";
// Small display pieces shared by the Tasks pages.
import type { CSSProperties, MouseEvent } from "react";
import { avatarColor, initials } from "@/lib/funding";
import { PRIORITIES, SIZE_HINTS, dueLabel, todayCT, tsk, waited, type Board, type Card, type Status } from "@/lib/tasks";
import { useTasks } from "./shell";

export { Sheet, toast, Loading, Empty, btnCta, btnGhost, btnSmall, inputCls, inputBase, card, bigBtn, monoLabel, muted, faint, sectionTitle, linkCls, ErrorLine } from "@/app/portal/inventory/_components/ui";

export const chipBtn = (on: boolean) =>
  `portal-surface shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-semibold ${on
    ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
    : "border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] text-[color:var(--p-text)]"}`;

export const redText = "text-[color:var(--t-late)]";
export const lbl = "text-xs font-semibold uppercase tracking-[0.06em] text-[color:var(--t-muted)]";
export const box = "portal-surface rounded-[14px] border border-[color:var(--t-line)] bg-[color:var(--p-surface)] shadow-[0_1px_2px_rgba(63,15,26,0.06)]";
export const solidBtn = "inline-flex items-center justify-center rounded-xl bg-[color:var(--p-cta-bg)] px-3.5 py-[9px] text-[13px] font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";
export const tint = (c: string) => ({ "--c": c }) as CSSProperties;
/** "Leo T." */
export const short = (name: string | undefined) => { const w = (name ?? "Someone").trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1]![0]}.` : w[0]!; };

export function Face({ id, size = 24 }: { id: string; size?: number | string }) {
  const { person } = useTasks();
  const name = person(id)?.name ?? "Former member";
  const s = typeof size === "number" ? `${size}px` : size;
  return (
    <span title={name} aria-label={name} role="img" className="inline-grid shrink-0 place-items-center rounded-full border-2 border-[color:var(--p-surface)] font-bold text-white"
      style={{ width: s, height: s, background: avatarColor(id), fontSize: `max(7px, calc(${s} * 0.38))` }}>{initials(name)}</span>
  );
}

export function Faces({ ids, size = 22 }: { ids: string[]; size?: number | string }) {
  if (!ids.length) return null;
  return (
    <span className="inline-flex items-center">
      {ids.slice(0, 3).map((id, i) => <span key={id} className={`flex ${i ? "-ml-1.5" : ""}`}><Face id={id} size={size} /></span>)}
      {ids.length > 3 && <span className="ml-1 text-xs text-[color:var(--p-text-faint)]">+{ids.length - 3}</span>}
    </span>
  );
}

export function StatusChip({ s }: { s: Status | undefined }) {
  if (!s) return null;
  return <span className="tsk-tint inline-flex shrink-0 items-center whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[length:var(--td,11px)] font-bold" style={tint(s.color)}>{s.name}</span>;
}

export function BoardChip({ b, colored }: { b: Board | undefined; colored?: boolean }) {
  if (!b) return null;
  const cls = "inline-block max-w-[10rem] truncate rounded-[10px] px-2 py-0.5 text-[11px] font-semibold";
  return colored ? <span className={`tsk-tint ${cls}`} style={tint(b.color)}>{b.name}</span> : <span className={`${cls} bg-[color:var(--t-chip)] text-[color:var(--t-chip-text)]`}>{b.name}</span>;
}

export const LabelChip = ({ l }: { l: { name: string; color: string } }) => <span className="tsk-tint rounded-[10px] px-2 py-0.5 text-[11px] font-semibold" style={tint(l.color)}>{l.name}</span>;
export const SizeChip = ({ s }: { s: string | null }) => (s ? <span title={SIZE_HINTS[s as "S"]} className="rounded-[5px] border border-[color:var(--t-band-line)] px-1 font-mono text-[length:min(10px,var(--td,10px))] text-[color:var(--p-accent)]">{s}</span> : null);

export function PriorityChip({ p }: { p: Card["priority"] }) {
  const x = PRIORITIES.find((q) => q.key === p);
  return x?.cls ? <span className={`shrink-0 rounded-md px-1.5 py-px text-[length:min(10px,var(--td,10px))] font-bold ${x.cls}`}>{x.label}</span> : null;
}

export function DueText({ due, done }: { due: string | null; done?: boolean }) {
  if (!due) return null;
  const d = dueLabel(due, todayCT());
  return <span className={`whitespace-nowrap text-[length:var(--td,11px)] font-semibold ${done ? "text-[color:var(--t-muted)]" : d.tone === "late" ? redText : d.tone === "soon" ? "text-[color:var(--t-soon)]" : ""}`}>{done ? new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : d.text}</span>;
}

/** A thin bar with its percentage, for a task's subtasks. */
export function SubBar({ done, total, tight }: { done: number; total: number; tight?: boolean }) {
  const pct = total ? Math.floor((done / total) * 100) : 0;
  return (
    <span className={`inline-flex items-center whitespace-nowrap align-middle ${tight ? "gap-1" : "gap-1.5"}`} title={`${done} of ${total} subtask${total === 1 ? "" : "s"} done`}>
      <span role="progressbar" aria-label="Subtasks done" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className={`h-1.5 overflow-hidden rounded-full bg-[color:var(--t-col)] [[data-portal-theme=heritage]_&]:bg-[#d8c69c] ${tight ? "w-6" : "w-14"}`}>
        <span className="block h-full rounded-full bg-[#15803d] transition-[width] motion-reduce:transition-none" style={{ width: `${pct}%` }} /></span>
      <span className="font-mono text-[length:var(--td,11px)] font-semibold text-[color:var(--t-muted)]">{pct}%</span>
    </span>
  );
}

export const blockerText = (b: Card["blockers"][number]) =>
  b.kind === "task" ? `Needs ${b.n ? `${tsk(b.n)} ` : ""}${b.label}` : b.kind === "purchase" ? `Waiting on ${b.label}` : `“${b.label}”`;

/** Opens in the side panel on wider screens when the page has one; otherwise it's a normal link. */
export const panelClick = (open?: () => void) => (e: MouseEvent) => {
  if (open && !e.metaKey && !e.ctrlKey && !e.shiftKey && window.matchMedia("(min-width: 768px)").matches) { e.preventDefault(); open(); }
};

export function HelpNote({ c }: { c: Card }) {
  const { person } = useTasks();
  if (!c.help) return null;
  return (
    <p className="my-1 rounded-md bg-[#fef3c7] px-2 py-1 text-[11.5px] font-semibold text-[#92400e]">
      ✋ {c.help.taker ? `${short(person(c.help.taker)?.name)} is helping` : `Needs help · ${waited(c.help.at)}`}{c.help.note ? `: ${c.help.note}` : ""}
    </p>
  );
}

/** Pick people from a searchable list. */
export function PeoplePicker({ people, picked, onToggle, missing }: { people: { id: string; name: string; subteams: string[] | null }[]; picked: string[]; onToggle: (id: string) => void; /** Training each person still needs for the task. A warning only. */ missing?: Record<string, string[]> }) {
  return (
    <ul className="max-h-[45vh] divide-y divide-[color:var(--p-border)] overflow-y-auto">
      {people.map((p) => {
        const on = picked.includes(p.id);
        return (
          <li key={p.id}>
            <button type="button" aria-pressed={on} onClick={() => onToggle(p.id)} className="flex min-h-12 w-full items-center gap-3 px-1 py-1.5 text-left text-[color:var(--p-text)]">
              <Face id={p.id} size={30} />
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span>
                {!!p.subteams?.length && <span className="block truncate text-xs text-[color:var(--p-text-muted)]">{p.subteams.join(", ")}</span>}
                {missing?.[p.id] && <span className="block text-xs font-semibold text-[color:var(--t-soon)]">⚠ No {missing[p.id]!.join(" or ")} yet</span>}</span>
              <span className={`text-lg font-bold ${on ? "text-[#15803d]" : "text-transparent"}`} aria-hidden>✓</span>
            </button>
          </li>
        );
      })}
      {!people.length && <li className="py-4 text-sm text-[color:var(--p-text-muted)]">Nobody by that name.</li>}
    </ul>
  );
}

export function ColorPick({ value, colors, onPick }: { value: string; colors: string[]; onPick: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Color">
      {colors.map((c) => (
        <button key={c} type="button" aria-label={c} aria-pressed={value === c} onClick={() => onPick(c)}
          className={`size-9 rounded-full border-2 ${value === c ? "border-[color:var(--p-text)] ring-2 ring-[color:var(--p-surface)] ring-inset" : "border-transparent"}`} style={{ background: c }} />
      ))}
    </div>
  );
}
