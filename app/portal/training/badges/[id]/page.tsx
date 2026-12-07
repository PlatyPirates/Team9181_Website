import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireTrn } from "@/lib/training-server";
import { isPast, shortDate, type BadgeRow, type MemberBadge } from "@/lib/training";
import { BadgeChip, Empty, Flag, PageHead, btnSmall, faint, muted, panel, sectionTitle } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";
import { deleteBadge, removeBadge } from "../../actions";
import BadgeForm from "../BadgeForm";
import AwardForm from "./AwardForm";

export const metadata: Metadata = { title: "Badge · Training" };

export default async function BadgePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/badges/${id}`, "badges");
  const sb = await createClient();
  const [{ data: b }, { data: held }, { data: people }] = await Promise.all([
    sb.from("trn_badges").select("*").eq("id", id).maybeSingle(),
    sb.from("trn_member_badges").select("*").eq("badge_id", id).order("awarded_at", { ascending: false }),
    sb.from("profiles").select("id, full_name, username, role").eq("status", "active").neq("role", "parent").order("full_name"),
  ]);
  if (!b) notFound();
  const badge = b as BadgeRow;
  const holders = (held ?? []) as MemberBadge[];
  const names = await peopleNames(sb, [...holders.map((h) => h.member_id), ...holders.map((h) => h.awarded_by)]);
  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <Link href="/portal/training/badges" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Badges</Link>
      <PageHead eyebrowText="TRN · Badge" title={badge.name} />
      <TrnNav active="badges" ctx={ctx} />
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Award by hand</h2>
        <div className="mt-3">
          <AwardForm badgeId={badge.id} people={(people ?? []).map((p) => ({ id: p.id as string, name: ((p.full_name as string) || (p.username as string)) }))} />
        </div>
      </section>
      <section className="mt-8">
        <h2 className={sectionTitle}>Holders ({holders.length})</h2>
        {holders.length ? (
          <ul className="mt-3 grid gap-1.5">
            {holders.map((h) => (
              <li key={h.member_id} className="flex flex-wrap items-center gap-2 text-sm">
                <Link href={`/portal/training/progress/${h.member_id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{names[h.member_id] ?? "Member"}</Link>
                <BadgeChip badge={badge} expiresAt={h.expires_at} size="sm" />
                <span className={muted}>{h.source === "manual" ? `awarded by ${names[h.awarded_by ?? ""] ?? "a Lead"}` : "from a track"} {shortDate(h.awarded_at)}</span>
                {h.expires_at && <Flag tone={isPast(h.expires_at) ? "bad" : "info"}>{isPast(h.expires_at) ? "expired" : "until"} {shortDate(h.expires_at)}</Flag>}
                {h.note && <span className={faint}>“{h.note}”</span>}
                <form action={removeBadge.bind(null, h.member_id, badge.id)}><button type="submit" className={btnSmall}>Remove</button></form>
              </li>
            ))}
          </ul>
        ) : <div className="mt-3"><Empty>Nobody has this badge yet.</Empty></div>}
      </section>
      <section className={`${panel} mt-8`}>
        <h2 className={sectionTitle}>Edit badge</h2>
        <div className="mt-3"><BadgeForm badge={badge} /></div>
        <form action={deleteBadge.bind(null, badge.id)} className="mt-4">
          <button type="submit" className={btnSmall}>Delete badge (removes it from everyone)</button>
        </form>
      </section>
    </main>
  );
}
