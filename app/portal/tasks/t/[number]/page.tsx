import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TaskView from "../../_components/TaskView";

export async function generateMetadata({ params }: { params: Promise<{ number: string }> }): Promise<Metadata> {
  return { title: `TSK-${(await params).number} · Tasks` };
}

export default async function Page({ params }: { params: Promise<{ number: string }> }) {
  const n = (await params).number;
  if (!/^\d{1,8}$/.test(n)) notFound();
  return <TaskView n={Number(n)} />;
}
