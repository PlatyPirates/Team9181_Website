import type { Metadata } from "next";
import { Overview } from "./_components/Overview";

export const metadata: Metadata = { title: "Scouting" };
export default function ScoutingPage() { return <Overview />; }
