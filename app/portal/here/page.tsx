import type { Metadata } from "next";
import { HereClient } from "./HereClient";
import { loadHere } from "./load";

export const metadata: Metadata = { title: "Check in" };

export default async function HerePage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const { me, open, meeting, photoMode } = await loadHere("/portal/here");
  const q = await searchParams;
  return <HereClient me={me} pass={null} open={open} meeting={meeting} photoMode={photoMode} expired={!!q.expired} />;
}
