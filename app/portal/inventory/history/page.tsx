import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/History";

export const metadata: Metadata = { title: "History · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
