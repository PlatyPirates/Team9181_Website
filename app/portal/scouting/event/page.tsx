import type { Metadata } from "next";
import { EventsPage } from "../_components/Events";

export const metadata: Metadata = { title: "Events · Competition" };
export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string; scan?: string }> }) {
  const { open, scan } = await searchParams;
  return <EventsPage key={open} first={open} scan={scan === "1"} />;
}
