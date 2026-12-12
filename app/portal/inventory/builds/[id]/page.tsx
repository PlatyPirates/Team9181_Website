import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/BuildPage";

export const metadata: Metadata = { title: "Build · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
