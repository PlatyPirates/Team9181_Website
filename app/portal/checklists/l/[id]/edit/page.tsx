import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EditList } from "../../../_components/ListForm";

export const metadata: Metadata = { title: "Edit list · Checklists" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^([0-9a-f-]{36})$/.test(id)) notFound();
  return <EditList id={id} />;
}
