import type { Metadata } from "next";
import { Overview } from "./_components/Overview";

export const metadata: Metadata = { title: "Competition" };
export default function ScoutingPage() { return <Overview />; }
