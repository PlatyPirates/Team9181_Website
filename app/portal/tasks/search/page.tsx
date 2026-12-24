import type { Metadata } from "next";
import Search from "../_components/Search";

export const metadata: Metadata = { title: "Search · Tasks" };

export default function Page() {
  return <Search />;
}
