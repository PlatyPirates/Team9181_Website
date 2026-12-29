import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, getTypes, loadEvent, requireEvt } from "@/lib/events-server";
import { SUBTEAMS } from "@/lib/profile";
import { wallParts } from "@/lib/events";
import { EventForm } from "../../_components/EventForm";
import { AddToCrew, OrganizersEditor, ShiftsRolesEditor } from "../../_components/CrewSetup";
import { ListsEditor } from "../../_components/lists";
import EvtPage from "../../_components/EvtPage";
import { btnGhost } from "../../_components/ui";

export const metadata: Metadata = { title: "Edit · Team Events" };

export default async function EditEvent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireEvt(`/portal/events/${id}/edit`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  if (!b.manages) redirect(`/portal/events/${id}`);
  const sb = await createClient();
  const [types, members, { data: badges }, { data: gt }] = await Promise.all([
    getTypes(sb),
    activeMembers(sb),
    sb.from("trn_badges").select("id, name").order("name"),
    sb.from("evt_events").select("guest_token").eq("id", id).maybeSingle(),
  ]);
  const ev = b.event;
  return (
    <EvtPage active="home" ctx={ctx} inner over="EVT · Edit" width="max-w-[1000px]" body="max-w-[1000px]" title={ev.title} actions={<Link href={`/portal/events/${id}`} className={btnGhost}>Back to the event</Link>}
      sub={<>Changes to the time, place or title update the team Calendar too, and people signed up get a note if the time or place moves.</>}>
      <div className="mt-6 space-y-6">
        <EventForm mode="edit" types={types} subteams={SUBTEAMS} event={ev} />
        <ShiftsRolesEditor eventId={id} defaultDate={wallParts(ev.starts_at).date}
          badges={(badges ?? []).map((x) => ({ id: x.id as string, name: x.name as string }))}
          shifts={b.shifts.map((s) => {
            const a = wallParts(s.starts_at); const z = wallParts(s.ends_at);
            return { id: s.id, label: s.label, date: a.date, start: a.time, end: z.time, capacity: s.capacity?.toString() ?? "", min_needed: s.min_needed?.toString() ?? "" };
          })}
          roles={b.roles.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity?.toString() ?? "", badge_id: r.badge_id ?? "" }))} />
        <ListsEditor eventId={id} lists={b.lists} slots={b.slots} claims={b.claims} guestToken={(gt?.guest_token as string | null) ?? null} />
        <OrganizersEditor eventId={id} current={b.organizers} members={members} />
        {ev.status !== "done" && ev.status !== "cancelled" && (
          <AddToCrew eventId={id} shifts={b.shifts.map((s) => ({ id: s.id, label: s.label }))} members={members} />
        )}
      </div>
    </EvtPage>
  );
}
