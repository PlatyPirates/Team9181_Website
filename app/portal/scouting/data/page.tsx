import type { Metadata } from "next";
import { EntriesPage } from "../_components/Data";

export const metadata: Metadata = { title: "Scouting entries · Competition" };
export default function Page() { return <EntriesPage />; }
