import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ListView from "../../_components/ListView";

export const metadata: Metadata = { title: "Checklist" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^([0-9a-f-]{36})$/.test(id)) notFound();
  return <ListView id={id} />;
}
