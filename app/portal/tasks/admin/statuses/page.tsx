import type { Metadata } from "next";
import Statuses from "../../_components/Statuses";

export const metadata: Metadata = { title: "Statuses · Tasks" };

export default function Page() {
  return <Statuses />;
}
