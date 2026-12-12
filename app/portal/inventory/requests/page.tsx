import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Requests";

export const metadata: Metadata = { title: "Requests · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
