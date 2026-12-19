import type { ReactNode } from "react";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { SiteFestiveProvider } from "@/components/SiteFestive";
import { getPublicSeasons } from "@/lib/portal-seasons-server";

export default async function SiteLayout({ children }: { children: ReactNode }) {
  // Seasons Leads switched on for the public website (cached; refreshed when a Lead saves).
  // Whether today falls inside a season is checked in the browser, so pages stay static.
  const seasons = await getPublicSeasons();
  return (
    <SiteFestiveProvider seasons={seasons}>
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </SiteFestiveProvider>
  );
}
