import { notFound } from "next/navigation";
import { LogView } from "@/components/seasons/views";
import { isOn } from "@/lib/site-seasons";
import { sitePages } from "@/lib/site-seasons-server";
import { Frame, needSeason, titled, yearParams, type YearParams } from "../../_pages";

export const generateStaticParams = yearParams;
export const generateMetadata = ({ params }: { params: YearParams }) => titled(params, "Captain's Log");
export default function LogPage({ params }: { params: YearParams }) { return <Frame><Body params={params} /></Frame>; }
async function Body({ params }: { params: YearParams }) {
  const s = await needSeason(params), pages = isOn(s.page, "log") ? await sitePages(s.year) : [];
  return pages.length ? <LogView s={s} pages={pages} /> : notFound();
}
