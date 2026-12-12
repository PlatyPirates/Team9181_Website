import type { Metadata } from "next";
import Home from "./_components/Home";

export const metadata: Metadata = { title: "Inventory" };

export default function Page() {
  return <Home />;
}
