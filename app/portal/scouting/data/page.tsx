import type { Metadata } from "next";
import { EntriesPage } from "../_components/Data";

export const metadata: Metadata = { title: "Data · Scouting" };
export default function Page() { return <EntriesPage />; }
