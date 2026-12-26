import type { Metadata } from "next";
import { TvClient } from "./TvClient";

// The shop TV: task boards in large type, read only. Like /kiosk, the page is a static shell and the screen
// holds a token from pairing (Tasks > Admin > Shop TV). /tv?b=<board> shows one board to someone signed in.
export const metadata: Metadata = { title: "Shop TV · Tasks", robots: { index: false } };

export default function TvPage() {
  return <TvClient />;
}
