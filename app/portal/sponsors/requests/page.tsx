import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireFunding, loadList, peopleNames, pendingCounts } from "@/lib/funding-server";
import { dateTime, seasonLabel } from "@/lib/funding";
import { money, type GiftListing } from "@/lib/purchases";
import { roleLabel, type Member } from "@/lib/auth";
import { ActButton, ApproveButtons } from "../items/[id]/client";
import { decideGiftSponsor, decideRequest } from "../admin/actions";
import { Empty, KindChip, PageHead, SponsorsNav, btnSmall, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Requests · Grants & Sponsors" };

const LEVEL: Record<string, string> = {
  read: "Read only",
  contributor: "Contributor (view, suggest, comment, work on assigned)",
  item: "Just the record they're helping with",
};

export default async function RequestsPage() {
  const ctx = await requireFunding("/portal/sponsors/requests", "approve");
  const sb = await createClient();
  const [{ data: reqs }, items, counts, { data: gifts }] = await Promise.all([
    sb.from("funding_access_requests").select("*").order("created_at", { ascending: false }).limit(60),
    loadList(ctx, { season: "all" }),
    pendingCounts(ctx),
    sb.rpc("pur_gift_totals"),
  ]);
  const givers = (gifts ?? []) as { user_id: string; name: string; total: number; listing: GiftListing | null; display_name: string | null }[];
  const asked = givers.filter((g) => g.listing === "asked");
  const listed = givers.filter((g) => g.listing === "published");
  const suggestions = items.filter((i) => i.status === "suggested");
  const requests = (reqs ?? []) as { id: string; user_id: string; level: string; reason: string | null; status: string; created_at: string; decided_by: string | null; decided_at: string | null }[];
  const ids = [...requests.map((r) => r.user_id), ...requests.map((r) => r.decided_by), ...suggestions.map((s) => s.createdBy)];
  const names = await peopleNames(sb, ids);
  const { data: people } = await sb.from("profiles").select("id, role, lead_title, student_title, mentor_title, is_team_admin, is_alumni, is_drive_team").in("id", requests.map((r) => r.user_id));
  const roleOf = new Map((people ?? []).map((p) => [p.id as string, roleLabel(p as unknown as Member)]));
  const open = requests.filter((r) => r.status === "pending");
  const done = requests.filter((r) => r.status !== "pending");

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="GRN · Grants & Sponsors" title="Requests">Suggested prospects, members to list as sponsors, and requests for access, waiting on a Lead.</PageHead>
      <SponsorsNav active="requests" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />

      <section className="mt-6">
        <h2 className={sectionTitle}>Suggested prospects</h2>
        {suggestions.length === 0 ? <div className="mt-2"><Empty>No suggestions waiting.</Empty></div> : (
          <ul className="mt-2 flex flex-col gap-2">
            {suggestions.map((s) => (
              <li key={s.id} className={`${panel} flex flex-wrap items-center gap-3`}>
                <span className="min-w-0 flex-1">
                  <Link href={`/portal/sponsors/items/${s.id}`} className="font-semibold hover:underline">{s.funder.name} · {s.title}</Link>
                  <span className={`block text-xs ${muted}`}>{seasonLabel(s.season)} · suggested by {s.createdBy ? names[s.createdBy] : "someone"}</span>
                </span>
                <KindChip kind={s.kind} />
                <ApproveButtons itemId={s.id} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className={sectionTitle}>Members to list as sponsors</h2>
        <p className={`text-sm ${muted}`}>People whose gifts through Purchases reached the sponsor amount and who asked to be listed. Publishing puts the name, and nothing else, on the public Sponsors page.</p>
        {asked.length === 0 ? <div className="mt-2"><Empty>Nobody is waiting to be listed.</Empty></div> : (
          <ul className="mt-2 flex flex-col gap-2">
            {asked.map((g) => (
              <li key={g.user_id} className={`${panel} flex flex-wrap items-center gap-3`}>
                <span className="min-w-0 flex-1 break-words">
                  <b>{g.display_name}</b>
                  <span className={`block text-xs ${muted}`}>{g.name} · {money(Number(g.total))} given</span>
                </span>
                <span className="flex gap-2">
                  <ActButton action={decideGiftSponsor.bind(null, g.user_id, true, g.display_name)} className={btnSmall}>Publish</ActButton>
                  <ActButton action={decideGiftSponsor.bind(null, g.user_id, false, null)} className={btnSmall}>Don&apos;t list</ActButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        {listed.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-sm">
            {listed.map((g) => (
              <li key={g.user_id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-words">{g.display_name} <span className={muted}>· on the Sponsors page</span></span>
                <ActButton action={decideGiftSponsor.bind(null, g.user_id, false, null)} className={btnSmall} confirmText={`Take ${g.display_name} off the Sponsors page?`}>Take down</ActButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className={sectionTitle}>Access requests</h2>
        {open.length === 0 ? <div className="mt-2"><Empty>No access requests waiting.</Empty></div> : (
          <ul className="mt-2 flex flex-col gap-2">
            {open.map((r) => (
              <li key={r.id} className={`${panel} flex flex-wrap items-center gap-3`}>
                <span className="min-w-0 flex-1">
                  <b>{names[r.user_id] ?? "Member"}</b> <span className={`text-xs ${muted}`}>· {roleOf.get(r.user_id)}</span>
                  <span className="block text-sm">{LEVEL[r.level]}</span>
                  {r.reason && <span className={`block text-sm ${muted}`}>&ldquo;{r.reason}&rdquo;</span>}
                  <span className={`block text-xs ${muted}`}>{dateTime(r.created_at)}</span>
                  {r.level === "item" && <span className={`block text-xs ${muted}`}>Approving gives them Edit assigned and Comment. Then add them to the record from its Team box.</span>}
                </span>
                <span className="flex gap-2">
                  <ActButton action={decideRequest.bind(null, r.id, true)} className={btnSmall}>Approve</ActButton>
                  <ActButton action={decideRequest.bind(null, r.id, false)} className={btnSmall}>Decline</ActButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        {done.length > 0 && (
          <details className="mt-4 text-sm">
            <summary className={`cursor-pointer ${muted}`}>Handled requests ({done.length})</summary>
            <ul className="mt-2 flex flex-col gap-1">
              {done.map((r) => (
                <li key={r.id} className={muted}>
                  {names[r.user_id]} · {LEVEL[r.level]} · {r.status} by {r.decided_by ? names[r.decided_by] : "–"} {r.decided_at ? dateTime(r.decided_at) : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </main>
  );
}
