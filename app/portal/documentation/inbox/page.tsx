import type { Metadata } from "next";
import { Inbox } from "../_components/Inbox";

export const metadata: Metadata = { title: "Inbox · Documentation" };
export default function Page() { return <Inbox />; }
