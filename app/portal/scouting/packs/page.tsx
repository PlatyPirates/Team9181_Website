import type { Metadata } from "next";
import { PackList } from "../_components/PackList";

export const metadata: Metadata = { title: "Season packs · Competition" };
export default function Page() { return <PackList />; }
