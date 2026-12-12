import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Locations";

export const metadata: Metadata = { title: "Locations · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
