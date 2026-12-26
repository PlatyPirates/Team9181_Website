// Drafts, for people who may publish: ?year=2024 (with &view=log or &view=photos), or one page with ?page=its-code.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LogView, PageView, PhotosView, SeasonView } from "@/components/seasons/views";
import { docHref } from "@/lib/docs";
import { previewPage, previewPages, previewSeason } from "@/lib/site-seasons-server";
import { Frame } from "../_pages";
import { PreviewBar } from "./_bar";

export const metadata: Metadata = { title: "Preview", robots: { index: false } };
type Search = Promise<{ year?: string; view?: string; page?: string }>;
export default function PreviewPage({ searchParams }: { searchParams: Search }) { return <Frame><Body searchParams={searchParams} /></Frame>; }

async function Body({ searchParams }: { searchParams: Search }) {
  await connection();
  const { year, view, page } = await searchParams;
  if (page) {
    const p = /^[a-z0-9]{4,12}$/.test(page) ? await previewPage(page) : null;
    if (!p) notFound();
    const s = (p.year ? await previewSeason(p.year) : null) ?? { year: p.year ?? new Date().getFullYear(), page: {}, log: [], photos: [], docs: [], media: {}, others: [] };
    return <><PreviewBar back={docHref(p.code)}>{p.approved ? "This version is approved for the website." : "This version isn't approved for the website yet."}</PreviewBar><PageView s={s} page={p} preview /></>;
  }
  const s = /^\d{4}$/.test(year ?? "") ? await previewSeason(Number(year)) : null;
  if (!s) notFound();  // also for anyone who may not publish
  return (
    <><PreviewBar back={`/portal/documentation/website/${year}`}>Only people who can publish see this. It shows what is saved now, with the entries, photos and docs that are approved.</PreviewBar>
      {view === "log" ? <LogView s={s} pages={await previewPages(s.year)} preview /> : view === "photos" ? <PhotosView s={s} preview /> : <SeasonView s={s} preview />}</>
  );
}
