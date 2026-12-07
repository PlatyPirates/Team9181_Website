import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireTrn } from "@/lib/training-server";
import { isPast, type BadgeRow } from "@/lib/training";
import { BadgeChip, Empty, PageHead, muted, panel, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";
import BadgeForm from "./BadgeForm";

export const metadata: Metadata = { title: "Badges · Training" };

export default async function Badges() {
  const ctx = await requireTrn("/portal/training/badges", "badges");
  const sb = await createClient();
  const [{ data }, { data: held }, { data: tracks }] = await Promise.all([
    sb.from("trn_badges").select("*").order("name"),
    sb.from("trn_member_badges").select("badge_id, expires_at"),
    sb.from("trn_tracks").select("title, badge_id").not("badge_id", "is", null),
  ]);
  const badges = (data ?? []) as BadgeRow[];
  const count = (id: string) => (held ?? []).filter((h) => h.badge_id === id && !isPast(h.expires_at as string | null)).length;
  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Badges" title="Badges">
        Badges are earned by finishing a track (pick the badge in the track) or awarded by hand, e.g. for training done before the portal.
        Badges with an expiry show greyed once expired, with a Renew button on the track.
      </PageHead>
      <TrnNav active="badges" ctx={ctx} />
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>New badge</h2>
        <div className="mt-3"><BadgeForm /></div>
      </section>
      <section className="mt-8">
        {badges.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {badges.map((b) => (
              <li key={b.id}>
                <Link href={`/portal/training/badges/${b.id}`} className={`${panel} block no-underline hover:border-[color:var(--p-border-strong)]`}>
                  <BadgeChip badge={b} />
                  <p className={`mt-1 text-sm ${muted}`}>
                    {count(b.id)} holder{count(b.id) === 1 ? "" : "s"} · {b.valid_days ? `valid ${b.valid_days} days` : "never expires"}
                    {(tracks ?? []).filter((t) => t.badge_id === b.id).map((t) => ` · from ${t.title as string}`).join("")}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        ) : <Empty>No badges yet.</Empty>}
      </section>
    </main>
  );
}
