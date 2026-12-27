import type { Metadata } from "next";
import { screenMetadata } from "@/lib/site-icon-server";
import { PitClient } from "./PitClient";

// The pit screen: our match, the next ones, queue times and batteries, in large type. A static shell like /tv; the
// screen is either signed in or holds a token from pairing (Competition > Pit screen). /pit?demo=1 needs neither.
export async function generateMetadata(): Promise<Metadata> {
  return { ...(await screenMetadata("pit", "/pit", "Pit")), title: "Pit screen · Competition", robots: { index: false } };
}

export default function PitPage() {
  return <PitClient />;
}
