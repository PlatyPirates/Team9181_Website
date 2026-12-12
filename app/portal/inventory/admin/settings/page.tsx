import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Settings";

export const metadata: Metadata = { title: "Settings · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
