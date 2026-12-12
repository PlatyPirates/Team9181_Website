import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/PartForm";

export const metadata: Metadata = { title: "New part · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
