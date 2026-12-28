// The icons of the website and of everything that can be installed from it (migration 0101). Leads change them in
// Settings > App settings > Website > App icons. The drawing is shared with the scouting app's icon (lib/scouting-icon.ts),
// which keeps its own table (0076) because people who set up tablets can change it too.
import { NO_BACKGROUND } from "@/lib/scouting-icon";

export const SITE_ICON_TAG = "site-icon";
export interface SiteIcon { version: number; choice: string; background: string }

const PARCHMENT = "#f1e6cf";
/** `choice` and `background` say what the standard icon in public/<key>-*.png is made of. */
export const ICON_APPS = [
  { key: "tab", label: "Browser tab", choice: "badge", background: NO_BACKGROUND, intro: "The small picture on a browser tab and in bookmarks, on every page." },
  { key: "site", label: "Website and portal", choice: "face", background: PARCHMENT, intro: "The Home Screen picture when someone adds or installs the website or the portal." },
  { key: "calendar", label: "Calendar", choice: "calendar", background: PARCHMENT, intro: "The team calendar, for phones and computers. Install it from any Calendar page." },
  { key: "kiosk", label: "Attendance kiosk", choice: "attendance", background: PARCHMENT, intro: "The check-in screen. Install it from /kiosk on the tablet." },
  { key: "pit", label: "Pit screen", choice: "pit", background: PARCHMENT, intro: "Matches, queue times and batteries. Install it from /pit." },
  { key: "crew", label: "Pit Crew", choice: "crew", background: PARCHMENT, intro: "Robot problems, the checklist and batteries, for phones and tablets. Install it from /pit-crew." },
  { key: "tasks-tv", label: "Tasks TV", choice: "tasks-tv", background: PARCHMENT, intro: "Task boards for the build space. Install it from /tv." },
  { key: "team-tv", label: "Dashboard TV", choice: "team-tv", background: PARCHMENT, intro: "The Team Dashboard on a big screen. Install it from /team-tv." },
] as const;
export type IconApp = (typeof ICON_APPS)[number]["key"];
export type SiteIcons = Partial<Record<IconApp, SiteIcon>>;

/** The sizes kept for an app. `safe` leaves room for the circle Android may cut the icon to. */
export const APP_ICON_SIZES = [{ name: "icon-180", size: 180 }, { name: "icon-192", size: 192 }, { name: "icon-512", size: 512 }, { name: "maskable-512", size: 512, safe: true }] as const;
export const TAB_ICON_SIZES = [{ name: "icon-48", size: 48 }, { name: "icon-192", size: 192 }] as const;
export type IconFile = (typeof APP_ICON_SIZES | typeof TAB_ICON_SIZES)[number]["name"];

/** The address changes with every save, so no browser keeps an old picture. */
const savedUrl = (app: IconApp, i: SiteIcon, f: IconFile) => `/site-icon/${i.version}/${app}-${f}.png`;
export const appIconUrl = (app: Exclude<IconApp, "tab">, icons: SiteIcons, f: (typeof APP_ICON_SIZES)[number]["name"]) => {
  const i = icons[app];
  return i ? savedUrl(app, i, f) : `/${app}-${f}.png`;
};
/** The tab's picture for showing in the portal; pages link it through tabIcons(). */
export const tabIconUrl = (icons: SiteIcons) => (icons.tab ? savedUrl("tab", icons.tab, "icon-192") : "/favicon.svg");
export const tabIcons = (icons: SiteIcons) => icons.tab
  ? [{ url: savedUrl("tab", icons.tab, "icon-48"), sizes: "48x48", type: "image/png" }, { url: savedUrl("tab", icons.tab, "icon-192"), sizes: "192x192", type: "image/png" }]
  : [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/favicon.svg", sizes: "any", type: "image/svg+xml" }];

/** Which picture an address like "tasks-tv-icon-192.png" means. */
export function iconFromFile(file: string): { app: IconApp; name: IconFile } | null {
  const app = ICON_APPS.find((a) => file.startsWith(`${a.key}-`))?.key;
  const name = app && (app === "tab" ? TAB_ICON_SIZES : APP_ICON_SIZES).find((s) => file === `${app}-${s.name}.png`)?.name;
  return app && name ? { app, name } : null;
}
