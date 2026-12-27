import type { Metadata } from "next";
import { screenMetadata } from "@/lib/site-icon-server";
import { TvClient } from "./TvClient";

// The shop TV: task boards in large type, read only. Like /kiosk, the page is a static shell and the screen
// holds a token from pairing (Tasks > Admin > Shop TV). /tv?b=<board> shows one board to someone signed in.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await screenMetadata("tasks-tv", "/tv", "Tasks TV")), title: "Shop TV · Tasks", robots: { index: false } };
}

export default function TvPage() {
  return <TvClient />;
}
