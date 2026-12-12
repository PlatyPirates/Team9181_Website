import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/LocationPage";

export const metadata: Metadata = { title: "Location · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
