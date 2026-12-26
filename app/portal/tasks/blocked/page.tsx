import type { Metadata } from "next";
import Stuck from "../_components/Stuck";

export const metadata: Metadata = { title: "Help & blocked · Tasks" };

export default function Page() {
  return <Stuck />;
}
