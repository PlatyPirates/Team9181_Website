import { liveSeasons } from "@/lib/site-seasons-server";
import type { ReactNode } from "react";
import PortalHeader from "@/components/PortalHeader";
import PortalBackButton from "@/components/PortalBackButton";
import { getMember } from "@/lib/auth";
import { getPortalTheme } from "@/lib/portal-theme-server";
import { getAvailableSeason, getSeasonChoice } from "@/lib/portal-seasons-server";
import { seasonCss } from "@/lib/portal-seasons";
import { cookies } from "next/headers";
import PortalSidebar from "@/components/PortalSidebar";
import { appsFor } from "@/lib/app-access";
import { SIDEBAR_COOKIE } from "@/lib/portal-sidebar";
import { profileGateBlocks } from "@/lib/profile-server";
import { siteIsLean } from "@/lib/cpu-meter";
import PresenceTracker from "@/components/presence/PresenceTracker";
import { DEFAULT_SNOW, FestiveProvider, MAX_SNOW, SNOW_COOKIE } from "@/components/FestiveContext";
import FestiveThemeOverlay from "@/components/FestiveThemeOverlay";

// Portal reads cookies + DB on every render; skip the Next 16
// cacheComponents prerender for the whole /portal subtree.
export const instant = false;

const SHELL =
  "portal-root min-h-[100vh] bg-[color:var(--p-bg)] bg-[radial-gradient(var(--p-grid-color)_1px,transparent_1px)] bg-[length:3px_3px] text-[color:var(--p-text)]";

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  const theme = await getPortalTheme();
  if (!member) {
    // Signed-out visitors see the auth shells directly; those apply their own
    // .portal-root wrapper so the chosen theme still takes effect.
    return <>{children}</>;
  }
  // App switcher on the left of app pages; remembers if it was collapsed.
  const sidebar = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed" ? "collapsed" : "open";
  // Until a non-Lead finishes the required profile, every app but Profile is locked.
  const locked = member.status === "active" && (await profileGateBlocks(member));
  const apps = (member.status === "active" ? await appsFor(member) : []).map(({ key, title, href, icon, color, soon }) => ({
    key, title, href, icon, color, soon,
    locked: locked && key !== "profile",
  }));
  const lean = member.status === "active" && (await siteIsLean());
  // Seasonal theme (Christmas, …): offered only while a Lead-enabled season is in
  // its date window, and drawn only if this member switched it on.
  const available = await getAvailableSeason();
  const seasonOn = available !== null && (await getSeasonChoice()) === available.key;
  const season = available && { key: available.key, label: available.label, icon: available.icon, on: seasonOn };
  // Christmas decorations: mounted here so they keep running between apps.
  const festive = seasonOn && available.decor === "winter";
  const snowRaw = Number((await cookies()).get(SNOW_COOKIE)?.value);
  const snow = Number.isFinite(snowRaw) && snowRaw >= 0 && snowRaw <= MAX_SNOW ? snowRaw : DEFAULT_SNOW;
  return (
    <div data-portal-theme={theme} data-portal-season={seasonOn ? available.key : undefined} className={`${SHELL}${festive ? " isolate" : ""}`}>
      {seasonOn && <style dangerouslySetInnerHTML={{ __html: seasonCss(available) }} />}
      <FestiveProvider on={festive} initialSnow={snow}>
        <PortalHeader member={member} theme={theme} season={season} festive={festive} publicSeasons={(await liveSeasons()).length > 0} />
        {festive && <FestiveThemeOverlay theme={theme} />}
        {member.status === "active" && (
          <PresenceTracker id={member.id} name={member.full_name || member.username} role={member.role} />
        )}
        {lean && (
          <p role="status" className="border-b border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-4 py-1.5 text-center text-xs text-[color:var(--p-text)]">
            Low-power mode until midnight: the website reached today&apos;s server-time budget, so Training autosave, time tracking and
            background reminders are paused. Everything else works as usual.
          </p>
        )}
        {/* With decorations on, leave room for the garland at the top and the forest at the bottom. */}
        <div className={`flex${festive ? " pt-16 pb-24" : ""}`}>
          {member.status === "active" && <PortalSidebar apps={apps} initial={sidebar} />}
          <div className="min-w-0 flex-1">
            <PortalBackButton />
            {children}
          </div>
        </div>
      </FestiveProvider>
    </div>
  );
}
