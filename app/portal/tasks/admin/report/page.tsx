import type { Metadata } from "next";
import Report from "../../_components/Report";

export const metadata: Metadata = { title: "Season report · Tasks" };

export default function Page() {
  return <Report />;
}
