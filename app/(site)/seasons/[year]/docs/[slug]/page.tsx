import { One, oneParams, oneTitle, type OneProps } from "../../../_one";
import { Frame } from "../../../_pages";

export const generateStaticParams = oneParams;
export const generateMetadata = ({ params }: OneProps) => oneTitle(params, false);
export default function Page({ params }: OneProps) { return <Frame><One params={params} log={false} /></Frame>; }
