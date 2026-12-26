import type { Metadata } from "next";
import { SeasonsView } from "@/components/seasons/views";
import { liveSeasons } from "@/lib/site-seasons-server";

export const metadata: Metadata = { title: "Seasons", description: "Every PlatyPirates season: the robot, the game, the events, and how we built it." };
export default async function SeasonsPage() { return <SeasonsView seasons={await liveSeasons()} />; }
