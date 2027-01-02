import type { Metadata } from "next";
import { HereClient } from "../HereClient";
import { loadHere } from "../load";

export const metadata: Metadata = { title: "Check in" };

export default async function HerePassPage({ params }: { params: Promise<{ pass: string }> }) {
  const { pass } = await params;
  const clean = /^[0-9a-f-]{36}\.\d+\.[0-9a-f]{32}$/i.test(pass) ? pass : null;
  const { me, open, meeting, photoMode, fmt, auto, celebrate } = await loadHere(`/portal/here/${pass}`);
  return <HereClient me={me} pass={clean} open={open} meeting={meeting} photoMode={photoMode} fmt={fmt} auto={auto} celebrate={celebrate} expired={!clean} />;
}
