import type { Metadata, Viewport } from "next";
import { iconLinks } from "@/lib/site-icon-server";
import CalendarApp from "./CalendarApp";

// The Calendar on its own, for phones: no portal around it. One static page: the service worker (public/calendar-sw.js) keeps
// a copy, and what it shows is kept on the device, so it opens at once and works with no connection.
export async function generateMetadata(): Promise<Metadata> {
  return { title: { absolute: "Calendar" }, manifest: "/calendar-app.webmanifest", appleWebApp: { title: "Calendar", statusBarStyle: "default" }, icons: await iconLinks("calendar"), robots: { index: false } };
}
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function CalendarAppPage() {
  return <CalendarApp />;
}
