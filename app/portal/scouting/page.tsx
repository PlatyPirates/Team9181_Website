import type { Metadata } from "next";
import { Overview } from "./_components/Overview";

export const metadata: Metadata = { title: "Competition" };
export default async function ScoutingPage({ searchParams }: { searchParams: Promise<{ nexus?: string }> }) {
  return <Overview scan={(await searchParams).nexus === "1"} />;
}
