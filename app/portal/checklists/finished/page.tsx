import type { Metadata } from "next";
import { Finished } from "../_components/Admin";

export const metadata: Metadata = { title: "Finished · Checklists" };

export default function Page() {
  return <Finished />;
}
