import type { Metadata } from "next";
import { EventsPage } from "../_components/Events";

export const metadata: Metadata = { title: "Events · Competition" };
export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams;
  return <EventsPage key={open} first={open} />;
}
