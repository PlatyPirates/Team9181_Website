import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamPage } from "../../_components/Teams";

export const metadata: Metadata = { title: "Team · Competition" };
export default async function Page({ params, searchParams }: { params: Promise<{ team: string }>; searchParams: Promise<{ event?: string }> }) {
  const { team } = await params;
  if (!/^\d{1,5}$/.test(team)) notFound();
  return <TeamPage key={team} team={Number(team)} event={(await searchParams).event} />;
}
