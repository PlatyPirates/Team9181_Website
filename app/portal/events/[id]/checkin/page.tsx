import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { activeMembers, getEvtSettings, loadEvent, requireEvt } from "@/lib/events-server";
import { whenLabel } from "@/lib/events";
import { CheckinBoard, type CrewPerson } from "../../_components/CheckinBoard";
import { PageHead, btnGhost, hintBox } from "../../_components/ui";

export const metadata: Metadata = { title: "Check-in · Team Events" };

export default async function CheckinPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireEvt(`/portal/events/${id}/checkin`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  if (!b.manages && !ctx.can("check_in")) redirect(`/portal/events/${id}`);
  const sb = await createClient();
  const [settings, members] = await Promise.all([getEvtSettings(sb), activeMembers(sb)]);
  const { event: ev, shifts, roles, signups, checkins, names } = b;
  const going = signups.filter((s) => s.status === "going");
  const ids = Array.from(new Set([...going.map((s) => s.member_id), ...checkins.map((c) => c.member_id)]));
  const crew: CrewPerson[] = ids.map((mid) => {
    const mine = going.filter((s) => s.member_id === mid);
    const c = checkins.find((x) => x.member_id === mid);
    const sh = mine.map((s) => shifts.find((x) => x.id === s.shift_id)?.label).filter(Boolean);
    const ro = mine.map((s) => roles.find((r) => r.id === s.role_id)?.name).filter(Boolean);
    return {
      id: mid, name: names[mid] ?? "Someone", helper: mine.some((s) => s.kind === "helper"),
      note: [shifts.length > 1 ? sh.join(", ") : "", ro.join(", ")].filter(Boolean).join(" · ") || "Signed up",
      needsOk: mine.some((s) => s.parent_ok === "pending" || s.parent_ok === "declined"),
      in_at: c?.in_at ?? null, out_at: c?.out_at ?? null, walkup: !!c?.walkup,
    };
  }).sort((a, z) => a.name.localeCompare(z.name));
  const others = members.filter((m) => !ids.includes(m.id)).map((m) => ({ id: m.id, name: m.name }));
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Check-in" title={ev.title} actions={<Link href={`/portal/events/${id}`} className={btnGhost}>Back to the event</Link>}>
        {whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}{ev.location ? ` · ${ev.location}` : ""}
      </PageHead>
      {ev.status === "done" && <p className={`${hintBox} mt-5`}>This crew list is Done. Changes here don&apos;t change hours until a Lead reopens it.</p>}
      <div className="mt-6">
        <CheckinBoard eventId={id} crew={crew} others={others} canOverride={ctx.can("check_in") || ctx.can("edit_any")} startQr={settings.checkin_default === "qr"} />
      </div>
    </main>
  );
}
