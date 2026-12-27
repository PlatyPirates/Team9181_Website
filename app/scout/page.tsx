import type { Metadata, Viewport } from "next";
import { iconUrl } from "@/lib/scouting-icon";
import { getScoutIcon } from "@/lib/scouting-icon-server";
import { tabIcons } from "@/lib/site-icon";
import { getSiteIcons } from "@/lib/site-icon-server";
import { ScoutApp } from "./ScoutApp";

// The offline scouting app. One static page: the service worker (public/scout-sw.js) keeps a copy, and
// everything live goes from the browser to Supabase, so using it costs no Vercel CPU.
// The Home Screen icon is picked under Scouting > Tablets; it's cached and only looked up again when it changes.
export async function generateMetadata(): Promise<Metadata> {
  const icon = await getScoutIcon();
  return {
    title: "Scouting",
    robots: { index: false },
    manifest: "/scout/app.webmanifest",
    appleWebApp: { capable: true, title: "Scouting", statusBarStyle: "black" },
    icons: { icon: tabIcons(await getSiteIcons()), apple: icon ? iconUrl(icon, "icon-180") : "/scout-180.png?v=2" },
  };
}
export const viewport: Viewport = { themeColor: "#3f0f1a", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function ScoutPage() {
  return <ScoutApp />;
}
