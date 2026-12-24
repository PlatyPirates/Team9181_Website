import type { Metadata } from "next";
import { redirect } from "next/navigation";
import BoardPage from "../../_components/BoardPage";

export const metadata: Metadata = { title: "Board · Tasks" };

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tv?: string }> }) {
  const { slug } = await params;
  if ((await searchParams).tv) redirect(`/tv?b=${encodeURIComponent(slug)}`);
  return <BoardPage slug={slug} />;
}
