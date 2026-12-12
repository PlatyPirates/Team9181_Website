import type { Metadata } from "next";
import { Suspense } from "react";
import View from "@/app/portal/inventory/_components/Orders";

export const metadata: Metadata = { title: "Orders · Inventory" };

export default function Page() {
  return <Suspense><View /></Suspense>;
}
