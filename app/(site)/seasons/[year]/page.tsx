import { SeasonView } from "@/components/seasons/views";
import { Frame, needSeason, titled, yearParams, type YearParams } from "../_pages";

export const generateStaticParams = yearParams;
export const generateMetadata = ({ params }: { params: YearParams }) => titled(params);
export default function SeasonPage({ params }: { params: YearParams }) { return <Frame><Body params={params} /></Frame>; }
async function Body({ params }: { params: YearParams }) { return <SeasonView s={await needSeason(params)} />; }
