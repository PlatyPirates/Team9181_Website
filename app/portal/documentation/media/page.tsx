import type { Metadata } from "next";
import { isUuid } from "@/lib/docs";
import { Media, type MediaArgs } from "../_components/Media";

export const metadata: Metadata = { title: "Media · Documentation" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const s = await searchParams, one = (k: string) => (typeof s[k] === "string" ? s[k].slice(0, 200) : undefined), id = (k: string) => (isUuid(one(k)) ? one(k) : undefined);
  const init: MediaArgs = { q: one("q"), view: one("view"), album: id("album"), tag: one("tag"), season: /^\d{4}$/.test(one("season") ?? "") ? one("season") : undefined, event: id("event"), what: one("what"), share: one("share"), site: one("site"), add: one("add") };
  return <Media init={init} />;
}
