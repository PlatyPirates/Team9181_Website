// The last copy of someone's dashboards, kept on their device (localStorage) so the page is there at once and then updates by itself.
// It belongs to one person: signing out removes it, and so does someone else signing in on the same device.
import type { Page } from "@/lib/dashboard-client";

const P = "dash-kept:", MAX_AGE = 3 * 86400_000;
const keyOf = (me: string, team: boolean) => `${P}${me}|${team ? "team" : "mine"}`;
interface Copy { at: number; page: Page }

export function dropPages(exceptFor?: string) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(P) && !(exceptFor && k.startsWith(`${P}${exceptFor}|`))) localStorage.removeItem(k); } catch { /* storage off */ }
}
export function keptPage(me: string, team: boolean): Copy | null {
  try {
    dropPages(me);
    const c = JSON.parse(localStorage.getItem(keyOf(me, team)) ?? "null") as Copy | null;
    return c?.page && Date.now() - c.at < MAX_AGE ? c : null;
  } catch { return null; }
}
/** Returns when it was kept. */
export function keepPage(me: string, team: boolean, page: Page): number {
  const at = Date.now();
  try { localStorage.setItem(keyOf(me, team), JSON.stringify({ at, page })); }
  catch { try { localStorage.removeItem(keyOf(me, team)); } catch { /* storage off: it loads as it would without a copy */ } }
  return at;
}
