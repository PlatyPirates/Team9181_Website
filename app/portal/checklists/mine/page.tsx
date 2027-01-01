import type { Metadata } from "next";
import Mine from "../_components/Mine";

export const metadata: Metadata = { title: "My items · Checklists" };

export default function Page() {
  return <Mine />;
}
