import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getTypes, needsMe, requireEvt } from "@/lib/events-server";
import { EVENT_COLS, SIGNUP_COLS, nowMs, type EvtEvent, type Signup } from "@/lib/events";
import { EvtNav } from "./_components/nav";
import { Choices, EventRow, PageHead, btnCta, btnGhost, hintBox, muted, sectionTitle } from "./_components/ui";

export const metadata: Metadata = { title: "Team Events" };

export default async function EventsHome({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const ctx = await requireEvt("/portal/events");
  const q = await searchParams;
  const sb = await createClient();
  const nowIso = new Date(nowMs()).toISOString();
  const [types, { data: evs }, need] = await Promise.all([
    getTypes(sb),
    sb.from("evt_events").select(EVENT_COLS).in("status", ["draft", "open", "closed"]).gte("ends_at", nowIso).order("starts_at").limit(200),
    needsMe(ctx),
  ]);
  const typeKey = types.some((t) => t.key === q.type) ? q.type! : "all";
  const events = ((evs ?? []) as unknown as EvtEvent[]).filter((e) => typeKey === "all" || e.type_key === typeKey);
  const ids = events.map((e) => e.id);
  const { data: su } = ids.length ? await sb.from("evt_signups").select(SIGNUP_COLS).in("event_id", ids).neq("status", "dropped") : { data: [] };
  const signups = (su ?? []) as Signup[];
  const mineIds = new Set([ctx.me.id, ...ctx.students.map((s) => s.id)]);
  const typeOf = (k: string) => types.find((t) => t.key === k);
  const drafts = events.filter((e) => e.status === "draft");
  const live = events.filter((e) => e.status !== "draft");

  const note = (e: EvtEvent) => {
    const mine = signups.filter((s) => s.event_id === e.id && mineIds.has(s.member_id));
    const going = signups.filter((s) => s.event_id === e.id && s.status === "going");
    const crew = going.filter((s) => s.kind === "member").length;
    if (mine.length) {
      const w = mine.find((s) => s.status === "waitlist");
      const okWait = mine.find((s) => s.parent_ok === "pending");
      return <span className="font-semibold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]">
        {w ? `On the waitlist (#${w.wait_pos})` : "✓ You're going"}{okWait ? " · waiting on a parent OK" : ""}
      </span>;
    }
    return <span className={muted}>{crew} on the crew list{e.status === "closed" ? " · sign-ups closed" : ""}</span>;
  };

  const anyNeed = need.parentOks + need.wrapups + need.reflections + need.pitches > 0;
  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Team Events" title="Team Events"
        actions={<>
          {ctx.can("create") && <Link href="/portal/events/new" className={btnCta}>+ New team event</Link>}
          {ctx.can("pitch") && <Link href="/portal/events/new?pitch=1" className={btnGhost}>Pitch an event</Link>}
        </>}>
        Service, outreach, competitions and parties: sign up, see who&apos;s going, and log your hours.
      </PageHead>
      <EvtNav active="home" ctx={ctx} />

      {anyNeed && (
        <section className={`${hintBox} mt-5`}>
          <b>Waiting on you:</b>{" "}
          {[
            need.parentOks ? <Link key="p" className="underline" href="/portal/events/me">{need.parentOks} parent OK{need.parentOks === 1 ? "" : "s"}</Link> : null,
            need.wrapups ? <Link key="w" className="underline" href="/portal/events/me">{need.wrapups} wrap-up{need.wrapups === 1 ? "" : "s"}</Link> : null,
            need.reflections ? <Link key="r" className="underline" href="/portal/events/me">{need.reflections} reflection{need.reflections === 1 ? "" : "s"}</Link> : null,
            need.pitches ? <Link key="x" className="underline" href="/portal/events/pitches">{need.pitches} pitch{need.pitches === 1 ? "" : "es"} to review</Link> : null,
          ].filter(Boolean).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, " · ", x] : [x]), [])}
        </section>
      )}

      <div className="mt-5">
        <Choices active={typeKey} items={[
          { key: "all", label: "All", href: "/portal/events" },
          ...types.filter((t) => !t.archived).map((t) => ({ key: t.key, label: t.name, href: `/portal/events?type=${t.key}` })),
        ]} />
      </div>

      <section className="mt-6">
        <h2 className={sectionTitle}>Coming up</h2>
        {live.length ? (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {live.map((e) => <EventRow key={e.id} ev={e} type={typeOf(e.type_key)} note={note(e)} />)}
          </div>
        ) : <p className={`mt-2 text-sm ${muted}`}>Nothing on the schedule yet.{ctx.can("pitch") ? " Got an idea? Pitch it!" : ""}</p>}
      </section>

      {drafts.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Drafts</h2>
          <p className={`text-sm ${muted}`}>Only organizers see these until they&apos;re opened for sign-up.</p>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {drafts.map((e) => <EventRow key={e.id} ev={e} type={typeOf(e.type_key)} />)}
          </div>
        </section>
      )}

      <p className={`mt-8 text-sm ${muted}`}>
        Looking for past events? They&apos;re in the <Link className="underline" href="/portal/events/impact">Impact log</Link>.
      </p>
    </main>
  );
}
