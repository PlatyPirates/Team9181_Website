import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getTypes, peopleNames, requireEvt } from "@/lib/events-server";
import { EVENT_COLS, type EvtEvent } from "@/lib/events";
import { EvtNav } from "../_components/nav";
import { PitchDecision } from "../_components/forms";
import { EventRow, PageHead, btnCta, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Pitches · Team Events" };

export default async function PitchesPage() {
  const ctx = await requireEvt("/portal/events/pitches", ["pitch", "approve_pitches"]);
  const sb = await createClient();
  const approver = ctx.can("approve_pitches");
  const [types, { data: open }, { data: past }] = await Promise.all([
    getTypes(sb),
    sb.from("evt_events").select(EVENT_COLS).eq("status", "pitch").order("starts_at"),
    sb.from("evt_events").select(EVENT_COLS).eq("pitched_by", ctx.me.id).neq("status", "pitch").order("created_at", { ascending: false }).limit(30),
  ]);
  const pitches = ((open ?? []) as unknown as EvtEvent[]).filter((e) => approver || e.pitched_by === ctx.me.id);
  const mine = (past ?? []) as unknown as EvtEvent[];
  const names = await peopleNames(sb, pitches.map((p) => p.pitched_by));
  const typeOf = (k: string) => types.find((t) => t.key === k);
  return (
    <main className="mx-auto max-w-[1000px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Team Events" title={approver ? "Pitches" : "My pitches"}
        actions={ctx.can("pitch") ? <Link href="/portal/events/new?pitch=1" className={btnCta}>Pitch an event</Link> : undefined}>
        {approver ? "Ideas from the team. Approve one and it goes on the Calendar as a Draft, with the person who pitched it as an organizer." : "Ideas you've sent. A mentor or Lead approves them."}
      </PageHead>
      <EvtNav active="pitches" ctx={ctx} />
      <section className="mt-6 space-y-4">
        <h2 className={sectionTitle}>Waiting</h2>
        {pitches.length ? pitches.map((e) => (
          <div key={e.id} className={`${panel} space-y-3`}>
            <EventRow ev={e} type={typeOf(e.type_key)} note={<span className={muted}>Pitched by {names[e.pitched_by ?? ""] ?? "someone"}</span>} />
            {e.pitch_note && <p className="whitespace-pre-line text-sm">“{e.pitch_note}”</p>}
            {approver && e.pitched_by !== ctx.me.id ? <PitchDecision id={e.id} /> : <p className={`text-sm ${muted}`}>Waiting for a mentor or Lead.</p>}
          </div>
        )) : <p className={`text-sm ${muted}`}>No pitches waiting.</p>}
      </section>
      {mine.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Your past pitches</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {mine.map((e) => <EventRow key={e.id} ev={e} type={typeOf(e.type_key)} note={e.decision_note ? <span className={muted}>“{e.decision_note}”</span> : undefined} />)}
          </div>
        </section>
      )}
    </main>
  );
}
