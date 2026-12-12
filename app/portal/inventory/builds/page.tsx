import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Builds";

export const metadata: Metadata = { title: "Builds · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
