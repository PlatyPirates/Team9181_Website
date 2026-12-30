import { Suspense } from "react";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import HomeDeck from "@/components/HomeDeck";
import AppsHome from "../AppsHome";

export const metadata: Metadata = { title: "My Dashboard" };

/** My Dashboard opened by its own link or after a reload. Coming from the portal home it slides in without this page: see HomeDeck. */
export default async function DashboardPage() {
  const m = await requireMember("/portal/dashboard");
  return (
    <HomeDeck start="dash" me={m.id}>
      <Suspense fallback={<p className="px-6 py-16 text-center text-sm text-[color:var(--p-text-muted)]">Opening your apps…</p>}><AppsHome m={m} behind /></Suspense>
    </HomeDeck>
  );
}
