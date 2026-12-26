import type { Metadata } from "next";
import { isUuid } from "@/lib/docs";
import { Add } from "../_components/Add";

export const metadata: Metadata = { title: "Add a doc · Documentation" };
export default async function Page({ searchParams }: { searchParams: Promise<{ topic?: string; as?: string; want?: string; title?: string }> }) {
  const { topic, as, want, title } = await searchParams;
  return <Add topic={isUuid(topic) ? topic : undefined} notebook={as === "notebook"} want={isUuid(want) ? { id: want, title: (title ?? "").slice(0, 100) } : undefined} />;
}
