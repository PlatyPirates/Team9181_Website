import type { Metadata } from "next";
import { TeamsPage } from "../_components/Teams";

export const metadata: Metadata = { title: "Teams · Scouting" };
export default async function Page({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  return <TeamsPage event={(await searchParams).event} />;
}
