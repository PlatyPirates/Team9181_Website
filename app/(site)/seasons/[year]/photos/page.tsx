import { notFound } from "next/navigation";
import { PhotosView } from "@/components/seasons/views";
import { isOn } from "@/lib/site-seasons";
import { Frame, needSeason, titled, yearParams, type YearParams } from "../../_pages";

export const generateStaticParams = yearParams;
export const generateMetadata = ({ params }: { params: YearParams }) => titled(params, "Photos and video");
export default function PhotosPage({ params }: { params: YearParams }) { return <Frame><Body params={params} /></Frame>; }
async function Body({ params }: { params: YearParams }) {
  const s = await needSeason(params);
  return s.photos.length && isOn(s.page, "photos") ? <PhotosView s={s} /> : notFound();
}
