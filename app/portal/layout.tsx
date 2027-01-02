import { liveSeasons } from "@/lib/site-seasons-server";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import PortalHeader from "@/components/PortalHeader";
import PortalBackButton from "@/components/PortalBackButton";
import { getMember } from "@/lib/auth";
import { getPortalTheme } from "@/lib/portal-theme-server";
import { getAvailableSeason, getSeasonChoice } from "@/lib/portal-seasons-server";
import { seasonCss } from "@/lib/portal-seasons";
import { cookies } from "next/headers";
import { connection } from "next/server";
import PortalSidebar, { SidebarProvider } from "@/components/PortalSidebar";
import { appsFor } from "@/lib/app-access";
import { CAL_LOOK_COOKIE, asCalLook } from "@/lib/calendar/look";
import { EVT_LOOK_COOKIE, asEvtLook } from "@/lib/events-look";
import { PUR_LOOK_COOKIE, asPurLook } from "@/lib/purchases-look";
import { SIDEBAR_COOKIE, type SidebarState } from "@/lib/portal-sidebar";
import type { PortalTheme } from "@/lib/portal-theme";
import type { SeasonButton } from "@/components/PortalSeasonToggle";
import { profileGateBlocks } from "@/lib/profile-server";
import { siteIsLean } from "@/lib/cpu-meter";
import PortalLoading, { LoadingArtProvider } from "@/components/PortalLoading";
import { loadingArt } from "@/lib/loading-art";
import { getLoadingSetting } from "@/lib/loading-art-server";
import PortalPageArea from "@/components/PortalPageArea";
import PresenceTracker from "@/components/presence/PresenceTracker";
import { DEFAULT_SNOW, FestiveProvider, MAX_SNOW, SNOW_COOKIE } from "@/components/FestiveContext";
import CelebrationHost from "@/components/Celebration";
import ReportButton from "@/components/report/ReportButton";
import { publicReports } from "@/lib/reports-server";
import FestiveThemeOverlay from "@/components/FestiveThemeOverlay";

// Portal reads cookies + DB on every render; skip the Next 16
// cacheComponents prerender for the whole /portal subtree.
export const instant = false;

// Installing from the portal gives an app that opens the portal. Not under /portal, where signed-out requests go to login.
export const metadata: Metadata = { manifest: "/member-app.webmanifest", appleWebApp: { title: "Platy Portal", statusBarStyle: "default" } };

const SHELL =
  "portal-root min-h-[100vh] bg-[color:var(--p-bg)] bg-[radial-gradient(var(--p-grid-color)_1px,transparent_1px)] bg-[length:3px_3px] text-[color:var(--p-text)]";

export default async function PortalLayout({ children }: { children: ReactNode }) {
  await connection(); // the season check below reads today's date
  const jar = await cookies();
  const theme = await getPortalTheme();
  // Signed-out visitors see the auth shells directly; those apply their own
  // .portal-root wrapper so the chosen theme still takes effect.
  if (!jar.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"))) return <>{children}{(await publicReports()) && <ReportButton theme={theme} signedIn={false} />}</>;
  // App switcher on the left of app pages; remembers if it was collapsed.
  const sidebar = jar.get(SIDEBAR_COOKIE)?.value === "collapsed" ? "collapsed" : "open";
  // Seasonal theme (Christmas, …): offered only while a Lead-enabled season is in
  // its date window, and drawn only if this member switched it on.
  const available = await getAvailableSeason();
  const seasonOn = available !== null && (await getSeasonChoice()) === available.key;
  // Christmas decorations: mounted here so they keep running between apps.
  const festive = seasonOn && available.decor === "winter";
  const season = available && { key: available.key, label: available.label, icon: available.icon, on: seasonOn };
  const art = loadingArt(await getLoadingSetting());
  // Nothing above asks the database who this is (seasons and the picture are cached), so the loading page goes out right away.
  return (
    <div data-portal-theme={theme} data-portal-season={seasonOn ? available.key : undefined} className={`${SHELL}${festive ? " isolate" : ""}`}>
      {seasonOn && <style dangerouslySetInnerHTML={{ __html: seasonCss(available) }} />}
      <LoadingArtProvider art={art}>
      <Suspense fallback={<PortalLoading full />}>
        <SignedIn theme={theme} sidebar={sidebar} season={season} festive={festive} calendarTabs={asCalLook(jar.get(CAL_LOOK_COOKIE)?.value) === "new"} eventsTabs={asEvtLook(jar.get(EVT_LOOK_COOKIE)?.value) === "new"} purchasesTabs={asPurLook(jar.get(PUR_LOOK_COOKIE)?.value) === "new"} snowRaw={Number(jar.get(SNOW_COOKIE)?.value)}>{children}</SignedIn>
      </Suspense>
      </LoadingArtProvider>
    </div>
  );
}

/** The header, the app list and the page, once we know who this is and what they can open. */
async function SignedIn({ theme, sidebar, season, festive, calendarTabs, eventsTabs, purchasesTabs, snowRaw, children }: {
  theme: PortalTheme; sidebar: SidebarState; season: SeasonButton | null; festive: boolean; calendarTabs: boolean; eventsTabs: boolean; purchasesTabs: boolean; snowRaw: number; children: ReactNode;
}) {
  const member = await getMember();
  if (!member) return <>{children}</>; // the session has run out
  const active = member.status === "active";
  // Until a non-Lead finishes the required profile, every app but Profile is locked.
  const [locked, open, lean, publicSeasons] = await Promise.all([
    active && profileGateBlocks(member), active ? appsFor(member) : [], active && siteIsLean(), liveSeasons(),
  ]);
  const apps = open.map(({ key, title, href, icon, color, soon }) => ({
    key, title, href, icon, color, soon,
    locked: locked && key !== "profile",
  }));
  const snow = Number.isFinite(snowRaw) && snowRaw >= 0 && snowRaw <= MAX_SNOW ? snowRaw : DEFAULT_SNOW;
  return (
    <FestiveProvider on={festive} initialSnow={snow}>
      <PortalHeader member={member} theme={theme} season={season} festive={festive} publicSeasons={publicSeasons.length > 0} />
      {festive && <FestiveThemeOverlay theme={theme} />}
      {active && (
        <PresenceTracker id={member.id} name={member.full_name || member.username} role={member.role} />
      )}
      {lean && (
        <p role="status" className="border-b border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] px-4 py-1.5 text-center text-xs text-[color:var(--p-text)]">
          Low-power mode until midnight: the website reached today&apos;s server-time budget, so Training autosave, time tracking and
          background reminders are paused. Everything else works as usual.
        </p>
      )}
      <SidebarProvider apps={apps} initial={sidebar}>
      {/* With decorations on, leave room for the garland at the top and the forest at the bottom. */}
      <div className={`flex${festive ? " pt-16 pb-24" : ""}`}>
        {active && <PortalSidebar calendarTabs={calendarTabs} eventsTabs={eventsTabs} purchasesTabs={purchasesTabs} />}
        <PortalPageArea className="min-w-0 flex-1">
          <PortalBackButton calendarTabs={calendarTabs} eventsTabs={eventsTabs} purchasesTabs={purchasesTabs} />
          {children}
        </PortalPageArea>
      </div>
      </SidebarProvider>
      {active && <CelebrationHost name={member.full_name || member.username} />}
      <ReportButton theme={theme} signedIn apps={apps.map(({ key, title, href }) => ({ key, title, href }))} />
    </FestiveProvider>
  );
}
