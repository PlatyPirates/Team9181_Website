import type { Metadata } from "next";
import { NotebookPrint } from "../../_components/NotebookPrint";

export const metadata: Metadata = { title: "Engineering notebook, Team 9181" };
export default async function Page({ searchParams }: { searchParams: Promise<{ season?: string; subteam?: string }> }) {
  const { season, subteam } = await searchParams;
  return <NotebookPrint season={/^20\d\d$/.test(season ?? "") ? Number(season) : undefined} subteam={subteam} />;
}
