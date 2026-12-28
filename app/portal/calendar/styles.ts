// Tailwind class strings shared by the calendar pages (portal theme tokens). Other apps use them too.
// The in-data-[cal-look=new]: parts only count inside the Calendar's new look (CalendarShell).
export const btnSmall =
  "rounded border border-[color:var(--p-border-strong)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-cta-bg)] hover:text-[color:var(--p-cta-text)] disabled:opacity-50 in-data-[cal-look=new]:rounded-lg in-data-[cal-look=new]:font-semibold";
export const btnCta =
  "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60 in-data-[cal-look=new]:rounded-xl in-data-[cal-look=new]:px-3.5 in-data-[cal-look=new]:py-[7px] in-data-[cal-look=new]:text-[13px]";
export const btnGhost =
  "rounded border border-[color:var(--p-border-strong)] px-3 py-2 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50 in-data-[cal-look=new]:rounded-xl in-data-[cal-look=new]:text-[13px] in-data-[cal-look=new]:font-semibold";
export const inputBase =
  "rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)] placeholder:text-[color:var(--p-text-faint)] in-data-[cal-look=new]:rounded-[10px]";
export const inputCls = `w-full ${inputBase}`;
export const labelCls = "mb-1 block font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] in-data-[cal-look=new]:font-[family-name:var(--font-body)] in-data-[cal-look=new]:text-xs in-data-[cal-look=new]:font-semibold in-data-[cal-look=new]:tracking-[0.06em] in-data-[cal-look=new]:text-[color:var(--p-text-muted)]";
export const chip = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.12em]";
export const card =
  "portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] in-data-[cal-look=new]:rounded-[14px] in-data-[cal-look=new]:border-[color:var(--t-line)] in-data-[cal-look=new]:shadow-[0_1px_2px_rgba(63,15,26,0.06)]";
export const eyebrow = "font-mono text-[0.72rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";
export const h1 = "mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]";
export const muted = "text-[color:var(--p-text-muted)]";
export const errorBox =
  "rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-3 text-sm text-[color:var(--p-error-text)]";
export const hintBox = "rounded border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm text-[color:var(--p-text)]";
