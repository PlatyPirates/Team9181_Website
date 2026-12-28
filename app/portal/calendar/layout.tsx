import type { Metadata } from "next";
import type { ReactNode } from "react";
import { iconLinks } from "@/lib/site-icon-server";

// Installing from any Calendar page gives an app that opens the Calendar, instead of the portal's own (app/portal/layout.tsx).
export async function generateMetadata(): Promise<Metadata> {
  return { manifest: "/calendar-app.webmanifest", appleWebApp: { title: "Calendar", statusBarStyle: "default" }, icons: await iconLinks("calendar") };
}

export default function CalendarLayout({ children }: { children: ReactNode }) {
  return children;
}
