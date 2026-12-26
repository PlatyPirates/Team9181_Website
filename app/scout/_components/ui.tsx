"use client";
import { useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from "react";
import { DEFAULT_PORTAL_THEME, isPortalTheme, type PortalTheme } from "@/lib/portal-theme";

// The theme stays on this device, so it works offline and on tablets nobody is signed in to.
const THEME = "scout-theme";
const themeChanged = (f: () => void) => { window.addEventListener(THEME, f); return () => window.removeEventListener(THEME, f); };
const readTheme = (): PortalTheme => { try { const t = localStorage.getItem(THEME) ?? ""; return isPortalTheme(t) ? t : DEFAULT_PORTAL_THEME; } catch { return DEFAULT_PORTAL_THEME; } };
export const useTheme = () => useSyncExternalStore(themeChanged, readTheme, () => DEFAULT_PORTAL_THEME);
export const pickTheme = (t: PortalTheme) => { try { localStorage.setItem(THEME, t); } catch { /* private window */ } window.dispatchEvent(new Event(THEME)); };

export const box = "portal-surface rounded-2xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-4 text-[color:var(--p-text)]";
export const muted = "text-[color:var(--p-text-muted)]";
export const lbl = "text-sm font-semibold uppercase tracking-[0.05em] text-[color:var(--p-text-muted)]";
export const head = "font-display text-xl font-bold text-[color:var(--p-text)] mb-0";
export const field = "portal-surface w-full rounded-xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-4 py-3 text-lg text-[color:var(--p-text)]";

/** Big enough to hit without looking. */
export function Btn({ on, alert, main, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; alert?: boolean; main?: boolean }) {
  const look = main || on
    ? alert ? "border-[#b91c1c] bg-[#b91c1c] text-white" : "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
    : alert ? "portal-surface border-[#b91c1c] bg-[color:var(--p-surface)] text-[#b91c1c] [[data-portal-theme=dark]_&]:text-[#f87171]" : "portal-surface border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] text-[color:var(--p-text)]";
  return <button type="button" aria-pressed={on} className={`min-h-[56px] min-w-0 touch-manipulation select-none rounded-2xl border-2 px-4 py-2 font-bold leading-tight active:scale-[0.98] disabled:opacity-40 ${/\btext-(sm|base|xl|\dxl)\b/.test(className) ? "" : "text-lg"} ${look} ${className}`} {...p} />;
}

export function Pill({ children, tone = "gold" }: { children: ReactNode; tone?: "gold" | "green" | "red" | "blue" }) {
  const c = { gold: "bg-[#c9a24b] text-[#3f0f1a]", green: "bg-[#15803d] text-white", red: "bg-[#b91c1c] text-white", blue: "bg-[#1d4ed8] text-white" }[tone];
  return <span className={`whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold ${c}`}>{children}</span>;
}

export function Note({ children, bad }: { children: ReactNode; bad?: boolean }) {
  return (
    <p role={bad ? "alert" : undefined} className={`mb-0 rounded-xl border p-3 text-base ${bad ? "border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] text-[color:var(--p-error-text)]" : "border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] text-[color:var(--p-text)]"}`}>{children}</p>
  );
}
