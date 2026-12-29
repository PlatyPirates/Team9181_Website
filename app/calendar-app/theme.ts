"use client";
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_PORTAL_THEME, isPortalTheme, type PortalTheme } from "@/lib/portal-theme";

// The same choice as the portal's (its cookie). Until someone picks one, the app follows the phone's light or dark setting.
const CHANGED = "calendar-app-theme";
const read = (): PortalTheme => {
  const v = document.cookie.match(/(?:^|; )portal-theme=([a-z]+)/)?.[1] ?? "";
  return isPortalTheme(v) ? v : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : DEFAULT_PORTAL_THEME;
};
const watch = (go: () => void) => {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  window.addEventListener(CHANGED, go);
  mq.addEventListener("change", go);
  return () => { window.removeEventListener(CHANGED, go); mq.removeEventListener("change", go); };
};
export const useAppTheme = () => useSyncExternalStore(watch, read, () => DEFAULT_PORTAL_THEME);
export const pickAppTheme = (t: PortalTheme) => {
  document.cookie = `portal-theme=${t}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new Event(CHANGED));
};

/** The phone's own bar above the app takes the app's color. */
export function useBarColor(theme: PortalTheme) {
  useEffect(() => {
    const root = document.querySelector("[data-portal-theme]");
    const color = root && getComputedStyle(root).getPropertyValue("--p-surface").trim();
    if (!color) return;
    let tag = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!tag) { tag = document.createElement("meta"); tag.name = "theme-color"; document.head.append(tag); }
    tag.content = color;
  }, [theme]);
}
