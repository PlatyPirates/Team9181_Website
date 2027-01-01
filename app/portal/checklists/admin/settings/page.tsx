import type { Metadata } from "next";
import Settings from "../../_components/Admin";

export const metadata: Metadata = { title: "Settings · Checklists" };

export default function Page() {
  return <Settings />;
}
