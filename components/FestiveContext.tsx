"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

// Christmas decorations state, shared by the header (snow slider), the falling
// snow and the home page's SnowPlay. Set up once in the portal layout.

/** The snow slider's steps: how many flakes are on screen, and the name shown for it. */
export const SNOW_STOPS: readonly { flakes: number; label: string }[] = [
  { flakes: 0, label: "None" },
  { flakes: 12, label: "Very light" },
  { flakes: 24, label: "Very light" },
  { flakes: 42, label: "Very light" }, // default
  { flakes: 60, label: "Light" },
  { flakes: 100, label: "Light" },
  { flakes: 150, label: "Light" },
  { flakes: 200, label: "Light" },
  { flakes: 250, label: "Light" },
  { flakes: 330, label: "Medium" },
  { flakes: 420, label: "Medium" },
  { flakes: 500, label: "Medium" },
  { flakes: 650, label: "Heavy" },
  { flakes: 820, label: "Heavy" },
  { flakes: 1000, label: "Heavy" },
  { flakes: 1200, label: "Blizzard" },
  { flakes: 1800, label: "Blizzard" },
  { flakes: 2600, label: "Blizzard" },
  { flakes: 3600, label: "Blizzard" },
  { flakes: 4800, label: "Blizzard" },
];
export const MAX_SNOW = 4800;

/** Flakes on screen. Saved per browser in this cookie. */
export const SNOW_COOKIE = "portal-snow-flakes";
export const DEFAULT_SNOW = 42;

/** The slider step closest to a flake count (e.g. one saved in the cookie). */
export function nearestSnowStop(flakes: number) {
  let best = 0;
  SNOW_STOPS.forEach((s, i) => {
    if (Math.abs(s.flakes - flakes) < Math.abs(SNOW_STOPS[best].flakes - flakes)) best = i;
  });
  return best;
}

export type Festive = { on: boolean; snow: number; setSnow: (flakes: number) => void };
/** Exported so the public website (components/SiteFestive.tsx) can supply its own values. */
export const FestiveCtx = createContext<Festive>({ on: false, snow: DEFAULT_SNOW, setSnow: () => {} });

export function FestiveProvider({ on, initialSnow, children }: { on: boolean; initialSnow: number; children: ReactNode }) {
  const [snow, setSnowState] = useState(initialSnow);
  const setSnow = useCallback((v: number) => {
    const n = Math.max(0, Math.min(MAX_SNOW, Math.round(v)));
    setSnowState(n);
    // Remembered like the theme choice; read by the layout on the next visit.
    document.cookie = `${SNOW_COOKIE}=${n}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, []);
  return <FestiveCtx.Provider value={{ on, snow, setSnow }}>{children}</FestiveCtx.Provider>;
}

export const useFestive = () => useContext(FestiveCtx);

/** Seconds for the snow on a home page tile to fill up: ~90s at the default, faster with more snow (12s at most snow). */
export function snowBuildSeconds(flakes: number) {
  return Math.max(12, Math.min(300, (90 * DEFAULT_SNOW) / Math.max(1, flakes)));
}
