import type { Metadata } from "next";
import { Templates } from "../_components/Templates";

export const metadata: Metadata = { title: "Templates · Checklists" };

export default function Page() {
  return <Templates />;
}
