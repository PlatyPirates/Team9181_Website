import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { myMissingFields } from "@/lib/profile-server";
import HomeDeck from "@/components/HomeDeck";
import AppsHome, { homeLocked } from "./AppsHome";

export const metadata: Metadata = { title: "Portal" };

export default async function PortalHome() {
  const m = await requireMember("/portal");
  return (
    <HomeDeck start="apps" me={m.id} locked={homeLocked(m, await myMissingFields(m))}>
      <AppsHome m={m} />
    </HomeDeck>
  );
}
