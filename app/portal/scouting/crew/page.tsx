import type { Metadata } from "next";
import { CrewSetupPage } from "../_components/CrewSettings";

export const metadata: Metadata = { title: "Pit Crew · Competition" };

export default function CrewPage() {
  return <CrewSetupPage />;
}
