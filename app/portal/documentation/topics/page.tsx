import type { Metadata } from "next";
import { Topics } from "../_components/Topics";

export const metadata: Metadata = { title: "Topics · Documentation" };
export default function Page() { return <Topics />; }
