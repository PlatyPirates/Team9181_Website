import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Parts";

export const metadata: Metadata = { title: "Parts · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
