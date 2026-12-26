import type { Metadata } from "next";
import { isUuid } from "@/lib/docs";
import { Add } from "../_components/Add";

export const metadata: Metadata = { title: "Add a doc · Documentation" };
export default async function Page({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  return <Add topic={isUuid(topic) ? topic : undefined} />;
}
