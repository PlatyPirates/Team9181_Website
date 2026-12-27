import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import HomeDeck from "@/components/HomeDeck";

export const metadata: Metadata = { title: "My Dashboard" };

/** My Dashboard opened by its own link or after a reload. Coming from the portal home it slides in without this page: see HomeDeck. */
export default async function DashboardPage() {
  await requireMember("/portal/dashboard");
  return <HomeDeck start="dash" />;
}
