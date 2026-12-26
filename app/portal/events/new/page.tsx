import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getTypes, requireEvt } from "@/lib/events-server";
import { SUBTEAMS } from "@/lib/profile";
import { EventForm } from "../_components/EventForm";
import { PageHead } from "../_components/ui";

export const metadata: Metadata = { title: "New · Team Events" };

export default async function NewEvent({ searchParams }: { searchParams: Promise<{ pitch?: string }> }) {
  const ctx = await requireEvt("/portal/events/new", ["create", "pitch"]);
  const pitch = (await searchParams).pitch === "1" || !ctx.can("create");
  if (pitch && !ctx.can("pitch")) redirect("/portal/events");
  const sb = await createClient();
  const [types, { data: scouting }] = await Promise.all([getTypes(sb), sb.rpc("sct_can", { want: "manage_event" })]);
  return (
    <main className="mx-auto max-w-[900px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Team Events" title={pitch ? "Pitch an event" : "New team event"}>
        {pitch ? "Tell us the basics. A mentor or Lead approves it, and then you help organize it." : "The basics first. Shifts, roles and organizers come next."}
      </PageHead>
      <div className="mt-6"><EventForm mode={pitch ? "pitch" : "create"} types={types} subteams={SUBTEAMS} scouting={scouting === true} /></div>
    </main>
  );
}
