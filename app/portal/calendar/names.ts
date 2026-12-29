"use client";
// How people's names are shown in the calendar's lists of who's coming. Kept on the device.
import { useSyncExternalStore } from "react";
import type { Person } from "@/lib/calendar/attendance";

export type NameStyle = "first" | "chips" | "bubbles" | "full" | "count";
export const NAME_STYLES: { value: NameStyle; label: string }[] = [
  { value: "first", label: "First names" },
  { value: "chips", label: "Bubbles and names" },
  { value: "bubbles", label: "Bubbles only" },
  { value: "full", label: "Full names" },
  { value: "count", label: "Just the numbers" },
];
const KEY = "calendar-names", CHANGED = "calendar-names";
const read = (): NameStyle => {
  try { return NAME_STYLES.find((s) => s.value === localStorage.getItem(KEY))?.value ?? "first"; } catch { return "first"; }
};
const watch = (fn: () => void) => {
  window.addEventListener(CHANGED, fn);
  window.addEventListener("storage", fn);
  return () => { window.removeEventListener(CHANGED, fn); window.removeEventListener("storage", fn); };
};
export const useNameStyle = () => useSyncExternalStore(watch, read, () => "first" as NameStyle);
export function pickNameStyle(v: NameStyle) {
  try { localStorage.setItem(KEY, v); } catch { /* private window */ }
  window.dispatchEvent(new Event(CHANGED));
}
export const nameIn = (p: Person, style: NameStyle) => (style === "full" ? p.name : p.short);
