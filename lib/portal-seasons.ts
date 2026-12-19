// Seasonal portal themes (Christmas first; Thanksgiving, 4th of July… later).
// Plain data + helpers, importable from client and server. Server reads live in
// lib/portal-seasons-server.ts, the member's on/off choice in lib/portal-theme-actions.ts.
//
// To add a season: add one entry to SEASONS below (key, label, date window,
// icon, tokens). Nothing else needs to change. The Lead page (Admin → Seasonal
// themes) lists it automatically, with its own on/off switch and date window
// (saved in portal_seasons, migration 0051). A season with no saved row is on.
//
// A season's theme sits ON TOP of the member's normal theme, so it has one
// palette per base theme (parchment, heritage, dark). Each palette re-points the
// same --p-* tokens the base themes use (app/globals.css), so every portal page
// recolors without component changes. Light-or-dark specific tweaks that pages
// make with [data-portal-theme=dark] keep working, because the base theme
// attribute stays as it is.

import type { PortalTheme } from "./portal-theme";

/** The --p-* token names a palette can set (without the leading `--p-`). */
export type SeasonTokens = Partial<Record<
  | "bg" | "grid-color" | "surface" | "surface-strong" | "text" | "text-muted" | "text-faint"
  | "accent" | "accent-strong" | "border" | "border-strong" | "input-bg"
  | "cta-bg" | "cta-text" | "cta-hover-bg" | "chip-bg" | "chip-text" | "hint-bg" | "hint-border"
  | "error-bg" | "error-border" | "error-text",
  string
>>;

export type SeasonPalette = {
  tokens: SeasonTokens;
  /** Heritage-style themes put light cards on a dark window: tokens inside .portal-surface and form fields. */
  surfaceTokens?: SeasonTokens;
  /** Text color inside text boxes / dropdowns (heritage-style themes, where inputs are light on a dark window). */
  inputText?: string;
  /** A faint repeating pattern drawn over the background (CSS url(...) value). */
  wallpaper?: string;
  /** A thin decorative strip along the bottom of the portal header (CSS background value). */
  headerStripe?: string;
};

export type Season = {
  key: string;
  label: string;
  /** Inclusive window, "MM-DD". When start is after end the window wraps the new year (e.g. 12-20 → 01-05). */
  start: string;
  end: string;
  /** Inner SVG markup for a 24×24, stroke-based icon (same style as the theme toggle icons). */
  icon: string;
  palettes: Record<PortalTheme, SeasonPalette>;
  /** Animated decorations drawn while the season is on (components/FestiveThemeOverlay.tsx etc.). */
  decor?: "winter";
};

/** Timezone the season windows are counted in (the team is in Central time). */
export const SEASON_TZ = "America/Chicago";

// Faint snowflake tiles. Drawn as SVG data URLs so they cost nothing to load.
const snow = (stroke: string, opacity: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'>` +
      `<defs><g id='f'><path d='M0-9V9M-7.8-4.5L7.8 4.5M-7.8 4.5L7.8-4.5M0-9l-2.5-2.5M0-9l2.5-2.5M0 9l-2.5 2.5M0 9l2.5 2.5'/></g>` +
      `<g id='s'><path d='M0-4V4M-3.5-2L3.5 2M-3.5 2L3.5-2'/></g></defs>` +
      `<g fill='none' stroke='${stroke}' stroke-width='1.2' stroke-linecap='round' opacity='${opacity}'>` +
      `<use href='%23f' x='30' y='28'/><use href='%23f' x='92' y='88'/>` +
      `<use href='%23s' x='88' y='26'/><use href='%23s' x='22' y='92'/><use href='%23s' x='60' y='60'/>` +
      `</g></svg>`,
  ).replace(/%2523/g, "%23")}")`;


export const SEASONS: readonly Season[] = [
  {
    key: "christmas",
    label: "Christmas",
    decor: "winter",
    start: "12-01",
    end: "12-31",
    // Christmas tree with a star
    icon: `<path d="M12 3.5 6.5 10.5h3L5.5 16.5h13l-4-6h3z"/><path d="M12 16.5v4"/><circle cx="12" cy="2" r="0.6" fill="currentColor"/>`,

    palettes: {
      // Snowy white with pine green and holly red.
      parchment: {
        tokens: {
          bg: "#f2f0ea",
          "grid-color": "rgba(18,56,38,0.07)",
          surface: "#fffefb",
          "surface-strong": "#fffefb",
          text: "#1b231f",
          "text-muted": "rgba(27,35,31,0.74)",
          "text-faint": "rgba(27,35,31,0.56)",
          accent: "#1f5c3f",
          "accent-strong": "#123826",
          border: "rgba(18,56,38,0.18)",
          "border-strong": "rgba(18,56,38,0.42)",
          "input-bg": "#fffefb",
          "cta-bg": "#b3261e",
          "cta-text": "#ffffff",
          "cta-hover-bg": "#86190f",
          "chip-bg": "#c9a24b",
          "chip-text": "#123826",
          "hint-bg": "rgba(179,38,30,0.08)",
          "hint-border": "rgba(31,92,63,0.32)",
        },
        wallpaper: snow("#1f5c3f", 0.12),
      },
      // Like Heritage, with a deep pine window in place of maroon (header stays maroon): cream cards, gold accents.
      heritage: {
        tokens: {
          bg: "#123826",
          "grid-color": "rgba(224,195,119,0.08)",
          surface: "#f7efdc",
          "surface-strong": "rgba(63,15,26,0.96)", // the usual Heritage maroon header
          text: "#fffdf8",
          "text-muted": "rgba(241,236,220,0.82)",
          "text-faint": "rgba(241,236,220,0.58)",
          accent: "#e0c377",
          "accent-strong": "#c9a24b",
          border: "rgba(241,236,220,0.16)",
          "border-strong": "rgba(201,162,75,0.55)",
          "input-bg": "#faf5e6",
          "cta-bg": "#c9a24b",
          "cta-text": "#123826",
          "cta-hover-bg": "#e0c377",
          "chip-bg": "#b3261e",
          "chip-text": "#fff8e4",
          "hint-bg": "rgba(201,162,75,0.15)",
          "hint-border": "rgba(201,162,75,0.5)",
        },
        surfaceTokens: {
          text: "#123826",
          "text-muted": "rgba(18,56,38,0.74)",
          "text-faint": "rgba(18,56,38,0.52)",
          accent: "#9e2219",
          "accent-strong": "#123826",
          border: "rgba(18,56,38,0.16)",
          "border-strong": "rgba(18,56,38,0.36)",
          "hint-bg": "rgba(179,38,30,0.1)",
          "hint-border": "rgba(31,92,63,0.36)",
        },
        inputText: "#123826",
        wallpaper: snow("#e0c377", 0.14),
      },
      // A winter night: pine-green window, dark red cards, maroon header, gold accents.
      dark: {
        tokens: {
          bg: "#0c2418",
          "grid-color": "rgba(224,195,119,0.06)",
          surface: "#3a1419",
          "surface-strong": "#3f0f1a",
          text: "#f3ece2",
          "text-muted": "rgba(243,236,226,0.78)",
          "text-faint": "rgba(243,236,226,0.55)",
          accent: "#e6c66f",
          "accent-strong": "#c9a24b",
          border: "rgba(243,236,226,0.14)",
          "border-strong": "rgba(201,162,75,0.5)",
          "input-bg": "#2a0d12",
          "cta-bg": "#c9a24b",
          "cta-text": "#2a0d12",
          "cta-hover-bg": "#e0c377",
          "chip-bg": "#c9a24b",
          "chip-text": "#2a0d12",
          "hint-bg": "rgba(201,162,75,0.12)",
          "hint-border": "rgba(201,162,75,0.42)",
          "error-bg": "rgba(0,0,0,0.25)",
          "error-border": "rgba(248,113,113,0.55)",
          "error-text": "#fecaca",
        },
        wallpaper: snow("#e8ece4", 0.07),
      },
    },
  },
];

export function findSeason(key: string | null | undefined): Season | undefined {
  return key ? SEASONS.find((s) => s.key === key) : undefined;
}

const MD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isMonthDay = (v: string) => MD.test(v);

/** Today's date as "MM-DD" in the team's timezone. */
export function todayMonthDay(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: SEASON_TZ, month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "01";
  return `${get("month")}-${get("day")}`;
}

/** True when "MM-DD" `day` falls in the inclusive window (wrapping the new year if start > end). */
export function inWindow(day: string, start: string, end: string): boolean {
  return start <= end ? day >= start && day <= end : day >= start || day <= end;
}

/** Shown to Leads, e.g. "Dec 1 – Dec 31". */
export function formatWindow(start: string, end: string): string {
  const f = (md: string) => {
    const [m, d] = md.split("-").map(Number);
    return new Date(Date.UTC(2000, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };
  return `${f(start)} – ${f(end)}`;
}

const decl = (t: SeasonTokens) =>
  Object.entries(t).map(([k, v]) => `--p-${k}:${v};`).join("");

/**
 * The CSS for one season, scoped to `.portal-root[data-portal-season="<key>"]`.
 * Rendered as a <style> tag only while that season is turned on.
 */
export function seasonCss(season: Season): string {
  const out: string[] = [];
  for (const [theme, p] of Object.entries(season.palettes) as [PortalTheme, SeasonPalette][]) {
    const root = `.portal-root[data-portal-theme="${theme}"][data-portal-season="${season.key}"]`;
    const bg = [p.wallpaper, "radial-gradient(var(--p-grid-color) 1px, transparent 1px)"].filter(Boolean).join(",");
    const size = p.wallpaper ? "auto, 3px 3px" : "3px 3px";
    out.push(`${root}{${decl(p.tokens)}background-image:${bg};background-size:${size};}`);
    // Headings with no color class fall back to the public site's maroon (globals.css base
    // layer), which is unreadable on a dark window. Use the theme's text color instead; kept
    // in the base layer so any color class on a heading still wins.
    out.push(`@layer base{${root} :is(h1,h2,h3,h4,h5,h6){color:var(--p-text);}}`);
    if (p.surfaceTokens) out.push(`${root} .portal-surface{${decl(p.surfaceTokens)}}`);
    if (p.inputText) {
      out.push(
        `${root} :is(input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="range"]):not([type="color"]),select,textarea){--p-text:${p.inputText};color:${p.inputText};}`,
      );
    }
    if (p.headerStripe) {
      out.push(`${root} > header{border-bottom-width:0;}`);
      out.push(`${root} > header::after{content:"";position:absolute;left:0;right:0;bottom:-8px;height:8px;background:${p.headerStripe};pointer-events:none;}`);
    }
  }
  return out.join("\n");
}
