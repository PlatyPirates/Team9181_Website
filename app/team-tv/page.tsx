import type { Metadata } from "next";
import { screenMetadata } from "@/lib/site-icon-server";
import { TeamTv } from "./TeamTv";

// The Team Dashboard on a TV, in the shop or the pit. A static shell like /tv: the screen is either signed in or holds a
// token from pairing (Team Dashboard > TV). What it may show is decided by dash_tv() in 0098_dashboard_live.sql.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await screenMetadata("team-tv", "/team-tv", "Dashboard TV")), title: "Team Dashboard TV", robots: { index: false } };
}

export default function TeamTvPage() {
  return <TeamTv />;
}
