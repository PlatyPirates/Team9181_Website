import type { Metadata } from "next";
import type { ReactNode } from "react";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { SiteFestiveProvider } from "@/components/SiteFestive";
import ReportButton from "@/components/report/ReportButton";
import { publicReports } from "@/lib/reports-server";
import { getPublicSeasons } from "@/lib/portal-seasons-server";

// What a phone installs from the public pages. The kiosk, pit and TV screens have their own.
export const metadata: Metadata = { manifest: "/site.webmanifest", appleWebApp: { title: "PlatyPirates", statusBarStyle: "default" } };

export default async function SiteLayout({ children }: { children: ReactNode }) {
  // Seasons Leads switched on for the public website (cached; refreshed when a Lead saves).
  // Whether today falls inside a season is checked in the browser, so pages stay static.
  const seasons = await getPublicSeasons();
  return (
    <SiteFestiveProvider seasons={seasons}>
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
      <ReportButton visitors={await publicReports()} />
    </SiteFestiveProvider>
  );
}
