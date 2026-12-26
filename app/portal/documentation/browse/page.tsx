import type { Metadata } from "next";
import { isUuid } from "@/lib/docs";
import { Browse, type BrowseArgs } from "../_components/Browse";

export const metadata: Metadata = { title: "Browse · Documentation" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await searchParams, one = (k: string) => (typeof s[k] === "string" ? s[k].slice(0, 200) : undefined);
  const init: BrowseArgs = { q: one("q"), topic: isUuid(one("topic")) ? one("topic") : undefined, season: /^\d{1,4}$/.test(one("season") ?? "") ? one("season") : undefined, type: one("type"), kind: one("kind"), subteam: one("subteam"), checked: one("checked"), sort: one("sort"), find: one("find") };
  return <Browse key={JSON.stringify(init)} init={init} />;
}
