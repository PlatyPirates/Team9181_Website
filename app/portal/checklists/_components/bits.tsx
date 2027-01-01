"use client";
// Small pieces shared by the Checklists pages.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { avatarColor, initials } from "@/lib/funding";
import { SUBTEAMS } from "@/lib/profile";
import { dueText, isLate, short, type Round } from "@/lib/checklists";
import { appFileUrl } from "@/lib/app-files-client";
import { inputCls } from "@/app/portal/inventory/_components/ui";
import { useChk } from "./shell";

export { Sheet, Confirm, toast, Loading, Empty, btnCta, btnGhost, btnSmall, inputCls, bigBtn } from "@/app/portal/inventory/_components/ui";
export { box, lbl, solidBtn } from "@/components/portal/look";
export const quiet = "text-[color:var(--t-muted)]";
export const stuckText = "text-[color:var(--t-soon)]";
export const lateText = "text-[color:var(--t-late)]";
export const rowLine = "border-b border-[color:var(--t-row-line)] last:border-b-0";
export const lineBtn = "portal-surface inline-flex min-h-10 items-center justify-center rounded-xl border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-3.5 text-[13px] font-bold text-[color:var(--p-accent)]! no-underline hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60";
export const chipBtn = (on: boolean) => `shrink-0 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-[12.5px] font-semibold ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "bg-[color:var(--t-chip)] text-[color:var(--t-chip-text)]"}`;

export function Face({ id, size = 24 }: { id: string; size?: number }) {
  const { person } = useChk();
  const name = person(id)?.name ?? "Former member";
  return <span title={name} aria-label={name} role="img" className="inline-grid shrink-0 place-items-center rounded-full border-2 border-[color:var(--p-surface)] font-bold text-white" style={{ width: size, height: size, background: avatarColor(id), fontSize: Math.max(8, size * 0.38) }}>{initials(name)}</span>;
}
export function Faces({ ids, size = 24 }: { ids: string[]; size?: number }) {
  return (
    <span className="inline-flex items-center">
      {ids.slice(0, 3).map((id, i) => <span key={id} className={`flex ${i ? "-ml-1.5" : ""}`}><Face id={id} size={size} /></span>)}
      {ids.length > 3 && <span className="ml-1 text-xs text-[color:var(--t-muted)]">+{ids.length - 3}</span>}
    </span>
  );
}
export const TeamChip = ({ name }: { name: string | null }) => (name ? <span className="inline-block whitespace-nowrap rounded-[10px] bg-[color:var(--t-chip)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--t-chip-text)]">{name}</span> : null);

export function Bar({ done, stuck, total, className = "h-2", label }: { done: number; stuck: number; total: number; className?: string; label?: string }) {
  const w = (n: number) => `${total ? (100 * n) / total : 0}%`;
  return (
    <div role="progressbar" aria-label={label ?? "Progress"} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className={`flex overflow-hidden rounded-full bg-[color:var(--t-chip)] ${className}`}>
      <span className="bg-[#15803d] transition-[width]" style={{ width: w(done) }} /><span className="bg-[#d97706] transition-[width]" style={{ width: w(stuck) }} />
    </div>
  );
}
export function Due({ r, left = true }: { r: Round; left?: boolean }) {
  if (!r.due) return null;
  return <span className={left && isLate(r.due) ? `${lateText} font-semibold` : ""}>{r.name} by {dueText(r.due)}{left && isLate(r.due) ? " (late)" : ""}</span>;
}
/** "Leo T., Zoe M." */
export const useNames = () => { const { person, uid } = useChk(); return (ids: string[], you = false) => ids.map((id) => (you && id === uid ? "You" : short(person(id)?.name ?? "Former member"))).join(", "); };

const wideQ = "(min-width: 1180px)";
const onWide = (f: () => void) => { const m = window.matchMedia(wideQ); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
/** Room for the details beside the list. */
export const useWide = () => useSyncExternalStore(onWide, () => window.matchMedia(wideQ).matches, () => false);

/** Names as chips, and a list to add one from. */
export function PeoplePick({ value, onChange, label, only }: { value: string[]; onChange: (v: string[]) => void; label: string; only?: (role: string) => boolean }) {
  const { boot, person } = useChk();
  const rest = boot.people.filter((p) => !value.includes(p.id) && (!only || only(p.role)));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((id) => (
        <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[color:var(--t-chip)] py-0.5 pl-1 text-[12.5px] font-semibold text-[color:var(--t-chip-text)]">
          <Face id={id} size={22} /><span className="truncate">{person(id)?.name ?? "Former member"}</span>
          <button type="button" aria-label={`Take off ${person(id)?.name ?? "former member"}`} onClick={() => onChange(value.filter((v) => v !== id))} className="min-h-7 px-2 text-base leading-none">×</button>
        </span>
      ))}
      <select aria-label={label} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} className={`${inputCls} !w-auto max-w-[11rem]`}>
        <option value="">+ add someone</option>{rest.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}
export function TeamPick({ value, onChange, label, none = "No sub-team" }: { value: string | null; onChange: (v: string | null) => void; label: string; none?: string }) {
  return <select aria-label={label} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} className={inputCls}><option value="">{none}</option>{SUBTEAMS.map((s) => <option key={s} value={s}>{s}</option>)}</select>;
}
export function Check({ on, onChange, title, children, disabled }: { on: boolean; onChange: (v: boolean) => void; title: string; children?: ReactNode; disabled?: boolean }) {
  return <label className="flex items-start gap-2.5 py-1"><input type="checkbox" disabled={disabled} checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[#15803d]" /><span><b className="block">{title}</b>{children && <span className={`text-[12.5px] ${quiet}`}>{children}</span>}</span></label>;
}
export const RULE_TITLE = "Only people on an item can check it off";
export const RULE_TEXT = "Leave this off and anyone can check off anything. When it's on, an item with nobody on it is still open to everyone, and whoever runs the list can always check things off.";

/** A photo on an item, from this device while it's still being sent. */
export function PhotoThumb({ path, file, alt }: { path: string; file?: File; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true, mine: string | null = null;
    Promise.resolve().then(async () => {
      if (file) mine = URL.createObjectURL(file);
      const u = mine ?? (await appFileUrl("checklists", path).catch(() => null));
      if (live) setUrl(u); else if (mine) URL.revokeObjectURL(mine);
    });
    return () => { live = false; if (mine) URL.revokeObjectURL(mine); };
  }, [path, file]);
  const cls = "block h-28 w-full rounded-lg border border-[color:var(--t-line)] bg-[color:var(--p-hint-bg)] object-cover";
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} className={cls} /></a> : <span className={cls} />;
}
