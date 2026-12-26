import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { PageView } from "@/components/seasons/views";
import { codeOf, isOn, type PageSection } from "@/lib/site-seasons";
import { sitePages } from "@/lib/site-seasons-server";
import { findSeason, needSeason, titled, yearParams } from "./_pages";

// One approved page of a season: a log entry under /log, anything else under /docs.
type Params = Promise<{ year: string; slug: string }>;
export type OneProps = { params: Params };
const find = async (year: number, slug: string, log: boolean) => { const code = codeOf(slug); return /^[a-z0-9]{4,12}$/.test(code) ? (await sitePages(year, code)).find((p) => (p.type === "log") === log) : undefined; };

export async function oneParams() { return (await yearParams()).map((y) => ({ ...y, slug: "entry-none" })); }
export async function oneTitle(params: Params, log: boolean): Promise<Metadata> {
  const s = await findSeason(params), p = s && (await find(s.year, (await params).slug, log));
  return p ? titled(params, p.title, p.summary) : { title: "Seasons", robots: { index: false } };
}
export async function One({ params, log }: { params: Params; log: boolean }) {
  const s = await needSeason(params), p = await find(s.year, (await params).slug, log);
  const part: PageSection = log ? "log" : p?.section === "outreach" || p?.section === "offseason" ? p.section : "docs";
  return p && isOn(s.page, part) ? <PageView s={s} page={p} /> : notFound();
}
