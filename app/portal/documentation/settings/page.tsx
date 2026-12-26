import type { Metadata } from "next";
import { Settings } from "../_components/Settings";

export const metadata: Metadata = { title: "Settings · Documentation" };
export default function Page() { return <Settings />; }
