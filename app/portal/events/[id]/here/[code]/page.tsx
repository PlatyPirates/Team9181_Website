import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { loadEvent, requireEvt } from "@/lib/events-server";
import { whenLabel } from "@/lib/events";
import { SelfCheck } from "../../../_components/SelfCheck";
import EvtPage from "../../../_components/EvtPage";
import { muted, panel } from "../../../_components/ui";

export const metadata: Metadata = { title: "Check in · Team Events" };

// QR target: /portal/events/<id>/here/<code>. "-" as the code shows a box to type it.
export default async function HerePage({ params }: { params: Promise<{ id: string; code: string }> }) {
  const { id, code } = await params;
  const ctx = await requireEvt(`/portal/events/${id}/here/${code}`);
  const b = await loadEvent(id, ctx.me);
  if (!b) notFound();
  const c = b.checkins.find((x) => x.member_id === ctx.me.id);
  const clean = /^[A-Z0-9]{6}$/i.test(code) ? code.toUpperCase() : "";
  return (
    <EvtPage active="home" ctx={ctx} inner over="EVT · Check in" width="max-w-[560px]" body="max-w-[560px]" title={b.event.title}
      sub={<>{whenLabel(b.event.starts_at, b.event.ends_at, b.event.all_day)}{b.event.location ? ` · ${b.event.location}` : ""}</>}>
      <div className={`${panel} mt-6`}>
        {c && <p className={`mb-3 text-sm ${muted}`}>You checked in at {new Date(c.in_at).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" })}{c.out_at ? " and you're checked out" : ""}.</p>}
        <SelfCheck eventId={id} code={clean} isIn={!!c} isOut={!!c?.out_at} />
      </div>
      <p className="mt-4 text-sm"><Link className="underline" href={`/portal/events/${id}`}>Go to the event page</Link></p>
    </EvtPage>
  );
}
