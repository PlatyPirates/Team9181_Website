import type { Metadata, Viewport } from "next";
import { ScoutApp } from "./ScoutApp";

// The offline scouting app. One static page: the service worker (public/scout-sw.js) keeps a copy, and
// everything live goes from the browser to Supabase, so using it costs no Vercel CPU.
export const metadata: Metadata = {
  title: "Scouting",
  robots: { index: false },
  manifest: "/scout.webmanifest",
  appleWebApp: { capable: true, title: "Scouting", statusBarStyle: "black" },
  icons: { apple: "/scout-180.png" },
};
export const viewport: Viewport = { themeColor: "#3f0f1a", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function ScoutPage() {
  return <ScoutApp />;
}
