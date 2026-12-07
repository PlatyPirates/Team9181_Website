// Profile → Training card: badges (visible to members), tracks completed and the
// current module (only for people who can see this member's progress; RLS decides).
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { memberBadges } from "@/lib/training-server";
import { BadgeChip } from "@/app/portal/training/_components/ui";
import { card, muted } from "@/components/profile/styles";

export default async function TrainingCard({ subjectId, isSelf }: { subjectId: string; isSelf: boolean }) {
  const sb = await createClient();
  const [badges, { data: prog }, { data: tracks }, { data: items }] = await Promise.all([
    memberBadges(sb, [subjectId]),
    sb.from("trn_progress").select("module_id, status, last_seen_at").eq("member_id", subjectId),
    sb.from("trn_tracks").select("id, title, slug").eq("status", "published"),
    sb.from("trn_track_items").select("track_id, module_id, required"),
  ]);
  const rows = (prog ?? []) as { module_id: string; status: string; last_seen_at: string }[];
  const done = new Set(rows.filter((r) => r.status === "completed").map((r) => r.module_id));
  const tracksDone = (tracks ?? []).filter((t) => {
    const req = (items ?? []).filter((i) => i.track_id === t.id && i.required);
    return req.length > 0 && req.every((i) => done.has(i.module_id as string));
  });
  const current = rows.filter((r) => r.status !== "completed").sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at))[0];
  const { data: cur } = current ? await sb.from("trn_modules").select("title, slug").eq("id", current.module_id).maybeSingle() : { data: null };
  if (!badges.length && !rows.length) {
    if (!isSelf) return null;
  }
  return (
    <section className={`${card} p-5`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Training</h2>
        <Link href={isSelf ? "/portal/training/progress/me" : `/portal/training/progress/${subjectId}`} className="text-sm text-[color:var(--p-accent)]">
          {isSelf ? "My training →" : "Details →"}
        </Link>
      </div>
      {badges.length ? (
        <div className="mt-3 flex flex-wrap gap-3">{badges.map((b) => <BadgeChip key={b.badge_id} badge={b.badge} expiresAt={b.expires_at} />)}</div>
      ) : <p className={`mt-2 text-sm ${muted}`}>No badges yet.</p>}
      {rows.length > 0 && (
        <dl className={`mt-3 space-y-1 text-sm ${muted}`}>
          <div><dt className="inline font-semibold text-[color:var(--p-text)]">Modules completed: </dt><dd className="inline">{done.size}</dd></div>
          {tracksDone.length > 0 && (
            <div><dt className="inline font-semibold text-[color:var(--p-text)]">Tracks completed: </dt><dd className="inline">{tracksDone.map((t) => t.title as string).join(", ")}</dd></div>
          )}
          {cur && (
            <div><dt className="inline font-semibold text-[color:var(--p-text)]">Working on: </dt>
              <dd className="inline"><Link href={`/portal/training/m/${cur.slug as string}`} className="underline">{cur.title as string}</Link></dd></div>
          )}
        </dl>
      )}
    </section>
  );
}
