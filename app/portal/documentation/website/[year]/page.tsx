import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SeasonEdit } from "../../_components/SeasonEdit";

export const metadata: Metadata = { title: "Season page · Documentation" };
export default async function Page({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  if (!/^20\d\d$/.test(year)) notFound();
  return <SeasonEdit key={year} year={Number(year)} />;
}
