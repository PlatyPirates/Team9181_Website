import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/PartPage";

export const metadata: Metadata = { title: "Part · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
