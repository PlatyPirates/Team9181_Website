import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Scan";

export const metadata: Metadata = { title: "Scan · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
