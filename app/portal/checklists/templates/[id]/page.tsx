import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TemplatePage } from "../../_components/Templates";

export const metadata: Metadata = { title: "Template · Checklists" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^(new|[0-9a-f-]{36})$/.test(id)) notFound();
  return <TemplatePage id={id} />;
}
