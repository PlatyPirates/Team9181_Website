import type { Metadata } from "next";
import { DashboardPage } from "../_components/Strategy";

export const metadata: Metadata = { title: "Dashboard · Competition" };
export default function Page() { return <DashboardPage />; }
