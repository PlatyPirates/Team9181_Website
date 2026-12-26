import type { Metadata } from "next";
import { Website } from "../_components/Website";

export const metadata: Metadata = { title: "Website · Documentation" };
export default function Page() { return <Website />; }
