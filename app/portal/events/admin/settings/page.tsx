import type { Metadata } from "next";
import { requireEvt } from "@/lib/events-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { EvtNav } from "../../_components/nav";
import { PageHead } from "../../_components/ui";
import EventSettings from "./Sections";

export const metadata: Metadata = { title: "Settings · Team Events" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string }> }) {
  const ctx = await requireEvt("/portal/events/admin/settings", "settings");
  const { drive } = await searchParams;
  return (
    <main className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Admin" title="Settings" actions={<AllSettingsLink app="events" />} />
      <EvtNav active="settings" ctx={ctx} />
      <EventSettings notice={drive} />
    </main>
  );
}
