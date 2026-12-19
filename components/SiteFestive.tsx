"use client";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { inWindow, todayMonthDay } from "@/lib/portal-seasons";
import type { PublicSeason } from "@/lib/portal-seasons-server";
import { DEFAULT_SNOW, FestiveCtx, MAX_SNOW, SNOW_COOKIE } from "./FestiveContext";
import FestiveThemeOverlay from "./FestiveThemeOverlay";
import SnowAmount from "./SnowAmount";

/*
 * Seasonal decorations on the public website. Leads switch a season on for the
 * site under Admin → Seasonal themes (migration 0054). The public pages are
 * static, so everything here is decided in the browser: whether today is inside
 * the season's dates, whether this visitor hid the decorations (localStorage),
 * and how much snow they picked (the same cookie as the portal's snow slider).
 */

const HIDE_KEY = "site-season-hidden"; // holds the key of the season this visitor hid

type SiteSeason = {
  /** The season in its dates today and switched on for the site, if any. */
  season: PublicSeason | null;
  /** Decorations showing (season available and not hidden by this visitor). */
  on: boolean;
  setOn: (on: boolean) => void;
};
const SiteSeasonCtx = createContext<SiteSeason>({ season: null, on: false, setOn: () => {} });
export const useSiteSeason = () => useContext(SiteSeasonCtx);

// Tiny browser-only stores. The server snapshot is "nothing yet", so the
// prerendered page has no decorations and they appear right after hydration.
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
}
const noSubscribe = () => () => {};
const readHidden = () => {
  try {
    return localStorage.getItem(HIDE_KEY) ?? "";
  } catch {
    return "";
  }
};
const readSnow = () => {
  const m = document.cookie.match(new RegExp(`(?:^|; )${SNOW_COOKIE}=(\\d+)`));
  const n = m ? Number(m[1]) : DEFAULT_SNOW;
  return Number.isFinite(n) ? Math.max(0, Math.min(MAX_SNOW, n)) : DEFAULT_SNOW;
};
function subscribeTheme(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}
const readTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "parchment");

export function SiteFestiveProvider({ seasons, children }: { seasons: PublicSeason[]; children: ReactNode }) {
  const today = useSyncExternalStore(noSubscribe, () => todayMonthDay(), () => null);
  const hidden = useSyncExternalStore(subscribe, readHidden, () => "");
  const snow = useSyncExternalStore(subscribe, readSnow, () => DEFAULT_SNOW);
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "parchment" as const);

  const season = today ? (seasons.find((s) => inWindow(today, s.start, s.end)) ?? null) : null;
  const on = !!season && hidden !== season.key;

  const setOn = useCallback(
    (next: boolean) => {
      if (!season) return;
      try {
        if (next) localStorage.removeItem(HIDE_KEY);
        else localStorage.setItem(HIDE_KEY, season.key);
      } catch {}
      notify();
    },
    [season],
  );
  const setSnow = useCallback((v: number) => {
    const n = Math.max(0, Math.min(MAX_SNOW, Math.round(v)));
    document.cookie = `${SNOW_COOKIE}=${n}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    notify();
  }, []);

  const seasonValue = useMemo(() => ({ season, on, setOn }), [season, on, setOn]);
  const festiveValue = useMemo(() => ({ on, snow, setSnow }), [on, snow, setSnow]);

  return (
    <SiteSeasonCtx.Provider value={seasonValue}>
      <FestiveCtx.Provider value={festiveValue}>
        {/* isolate keeps the stars and sleigh (z -10) above the page background but
            behind the content; pb-24 lets the page end scroll clear of the forest. */}
        <div className={on ? "relative isolate pb-24" : undefined}>
          {children}
          {on && <FestiveThemeOverlay theme={theme} />}
        </div>
      </FestiveCtx.Provider>
    </SiteSeasonCtx.Provider>
  );
}

// The portal's snow slider reads --p-* colors; these match the site's maroon header.
const headerVars = {
  "--p-border-strong": "rgba(201, 162, 75, 0.5)",
  "--p-hint-bg": "rgba(201, 162, 75, 0.25)",
  "--p-accent": "var(--color-gold-light)",
  "--p-text": "var(--color-cream)",
  "--p-text-muted": "rgba(241, 230, 207, 0.72)",
  "--p-surface": "var(--color-maroon-deep)",
} as CSSProperties;

/** Season button (and the snow slider while it's on) for the site header, beside the light/dark switch. */
export function SiteSeasonControls() {
  const { season, on, setOn } = useSiteSeason();
  if (!season) return null;
  const label = `${season.label} decorations`;
  return (
    <span className="flex items-center gap-2" style={headerVars}>
      {on && <SnowAmount hint={null} />}
      <button
        type="button"
        aria-pressed={on}
        aria-label={label}
        title={on ? `Hide the ${label}` : `Show the ${label}`}
        onClick={() => setOn(!on)}
        className={`flex size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors duration-300 ${
          on
            ? "border-gold/50 bg-gold/25 text-gold-light shadow-[inset_0_0_0_1px_rgba(201,162,75,0.6)]"
            : "border-gold/50 text-parchment/60 hover:border-gold hover:text-cream"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-[19px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          dangerouslySetInnerHTML={{ __html: season.icon }}
        />
      </button>
    </span>
  );
}
