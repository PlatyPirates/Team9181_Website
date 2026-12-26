import type { Metadata } from "next";
import Settings from "../../_components/Settings";

export const metadata: Metadata = { title: "Settings · Tasks" };

export default function Page() {
  return <Settings />;
}
