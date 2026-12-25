import type { Metadata } from "next";
import { EventsPage } from "../_components/Events";

export const metadata: Metadata = { title: "Events · Scouting" };
export default function Page() { return <EventsPage />; }
