import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EditDoc } from "../../../_components/EditDoc";

export const metadata: Metadata = { title: "Edit page · Documentation" };
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-z0-9]{3,12}$/i.test(code)) notFound();
  return <EditDoc key={code} code={code.toLowerCase()} />;
}
