import type { Metadata } from "next";
import { PitClient } from "./PitClient";

// The pit screen: our match, the next ones, queue times and batteries, in large type. A static shell like /tv; the
// screen is either signed in or holds a token from pairing (Competition > Pit screen). /pit?demo=1 needs neither.
export const metadata: Metadata = { title: "Pit screen · Competition", robots: { index: false } };

export default function PitPage() {
  return <PitClient />;
}
