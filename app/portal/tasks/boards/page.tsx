import type { Metadata } from "next";
import Boards from "../_components/Boards";

export const metadata: Metadata = { title: "Boards · Tasks" };

export default function Page() {
  return <Boards />;
}
