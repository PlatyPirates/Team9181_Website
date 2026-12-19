import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { Card, PageHero, Section } from "@/components/ui";
import { atLabel, whenLabel } from "@/lib/events";
import { GuestError } from "./GuestError";
import { guestKeyHash } from "../actions";
import { GuestLists, type GuestView } from "./GuestLists";

export const metadata: Metadata = { title: "Sign up", robots: { index: false, follow: false } };

// Guest link for a team event's sign-up lists. Anyone with the link can sign up by typing a name.
export default function GuestPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={null}>
      <Guest params={params} />
    </Suspense>
  );
}

async function Guest({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  if (!/^[\w-]{20,64}$/.test(token)) return <GuestError kind="not_found" />;
  const sb = await createClient();
  const { data } = await sb.rpc("evt_guest_view", { p_token: token, p_key: await guestKeyHash(false) });
  const view = data as GuestView | null;
  if (!view) return <GuestError kind="not_found" />;
  const ev = view.event;
  if (view.state !== "ok") {
    return <GuestError kind={view.state} title={ev.title}
      detail={view.state === "not_yet" && view.opens_at ? `It opens ${atLabel(view.opens_at)} (Central time). Come back then!` : undefined} />;
  }
  return (
    <main className="min-h-screen bg-parchment">
      <PageHero eyebrow="Platy Pirates · Team 9181" title={ev.title}>
        {whenLabel(ev.starts_at, ev.ends_at, ev.all_day)}{ev.location ? ` · ${ev.location}` : ""}
      </PageHero>
      <Section>
        <div className="mx-auto max-w-[760px] space-y-6">
          {ev.summary && <p className="whitespace-pre-line text-[1rem]">{ev.summary}</p>}
          {view.lists.length ? <GuestLists token={token} view={view} /> : <Card><p className="m-0">Nothing to sign up for right now.</p></Card>}
        </div>
      </Section>
    </main>
  );
}
