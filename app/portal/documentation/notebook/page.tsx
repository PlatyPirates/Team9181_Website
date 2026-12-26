import type { Metadata } from "next";
import { Notebook } from "../_components/Notebook";

export const metadata: Metadata = { title: "Engineering notebook · Documentation" };
export default function Page() { return <Notebook />; }
