// Competition's pieces, in the Tasks look.
import { box, lbl, solidBtn } from "@/components/portal/look";

export { errorBox, inputBase, inputCls, muted } from "@/app/portal/inventory/_components/ui";
export { lbl };
export const card = box;
export const btnCta = `${solidBtn} text-[color:var(--p-cta-text)]! no-underline`;
export const btnGhost = "portal-surface inline-flex items-center justify-center rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3.5 py-2 text-[13px] font-bold text-[color:var(--p-text)]! no-underline hover:border-[color:var(--p-accent)] disabled:opacity-60";
export const btnSmall = "portal-surface inline-flex items-center rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--p-accent)]! hover:bg-[color:var(--p-hint-bg)] disabled:opacity-60";
export const sectionTitle = "mb-2 font-display text-lg font-bold text-[color:var(--t-title)]";
