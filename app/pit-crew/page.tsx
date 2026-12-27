import type { Metadata, Viewport } from "next";
import { screenMetadata } from "@/lib/site-icon-server";
import { CrewApp } from "./CrewApp";

// Pit Crew, for phones and tablets: robot problems, the before-match checklist and batteries. Members without See Pit Crew
// get a small pit screen here, and can report a problem. One static page: the service worker (public/crew-sw.js) keeps a copy,
// and everything live goes from the browser to Supabase.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await screenMetadata("crew", "/pit-crew", "Pit Crew")), title: "Pit Crew · Competition", robots: { index: false } };
}
export const viewport: Viewport = { themeColor: "#3f0f1a", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function PitCrewPage() {
  return <CrewApp />;
}
