import type { Metadata } from "next";
import { Start } from "../_components/ListForm";

export const metadata: Metadata = { title: "Start a list · Checklists" };

export default function Page() {
  return <Start />;
}
