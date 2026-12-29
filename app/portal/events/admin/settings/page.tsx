import type { Metadata } from "next";
import { requireEvt } from "@/lib/events-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import EvtPage from "../../_components/EvtPage";
import EventSettings from "./Sections";

export const metadata: Metadata = { title: "Settings · Team Events" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string }> }) {
  const ctx = await requireEvt("/portal/events/admin/settings", "settings");
  const { drive } = await searchParams;
  return (
    <EvtPage active="settings" ctx={ctx} over="EVT · Admin" width="max-w-[1100px]" body="max-w-[1100px]" title="Settings" actions={<AllSettingsLink app="events" />}>
      <EventSettings notice={drive} />
    </EvtPage>
  );
}
