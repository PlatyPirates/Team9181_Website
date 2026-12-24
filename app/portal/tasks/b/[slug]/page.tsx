import type { Metadata } from "next";
import BoardPage from "../../_components/BoardPage";

export const metadata: Metadata = { title: "Board · Tasks" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <BoardPage slug={(await params).slug} />;
}
