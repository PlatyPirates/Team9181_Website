import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Labels";

export const metadata: Metadata = { title: "Labels · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
