import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocPage } from "../../_components/DocPage";

export const metadata: Metadata = { title: "Documentation" };
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[a-z0-9]{3,12}$/i.test(code)) notFound();
  return <DocPage key={code} code={code.toLowerCase()} />;
}
