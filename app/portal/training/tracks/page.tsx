import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireTrn, writableAreas } from "@/lib/training-server";
import { AREAS, shortDate, type TrackRow } from "@/lib/training";
import { AreaChip, Empty, Flag, PageHead, muted, panel, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";
import NewTrackForm from "./NewTrackForm";

export const metadata: Metadata = { title: "Tracks · Training" };

export default async function Tracks() {
  const ctx = await requireTrn("/portal/training/tracks", "publish");
  const sb = await createClient();
  const [{ data }, { data: items }] = await Promise.all([
    sb.from("trn_tracks").select("*").order("title"),
    sb.from("trn_track_items").select("track_id"),
  ]);
  const tracks = ((data ?? []) as TrackRow[]).filter((t) => ctx.can("all_areas") || t.areas.some((a) => ctx.areas.includes(a)));
  const n = new Map<string, number>();
  for (const i of items ?? []) n.set(i.track_id as string, (n.get(i.track_id as string) ?? 0) + 1);

  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="TRN · Tracks" title="Tracks">
        A track is an ordered path of modules, like &ldquo;New programmer&rdquo;. In a step-by-step track each module opens once the required ones before it are done.
      </PageHead>
      <TrnNav active="tracks" ctx={ctx} />
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>New track</h2>
        <div className="mt-3"><NewTrackForm areas={writableAreas(ctx, AREAS)} /></div>
      </section>
      <section className="mt-8">
        {tracks.length ? (
          <ul className="grid gap-2">
            {tracks.map((t) => (
              <li key={t.id} className={panel}>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/portal/training/tracks/${t.id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{t.title}</Link>
                  {t.areas.map((a) => <AreaChip key={a} area={a} />)}
                  <Flag tone={t.status === "published" ? "info" : "warn"}>{t.status}</Flag>
                </div>
                <p className={`mt-1 text-sm ${muted}`}>
                  {n.get(t.id) ?? 0} modules · {t.sequential ? "step by step" : "any order"} · updated {shortDate(t.updated_at)}
                  {t.status === "published" && <> · <Link href={`/portal/training/t/${t.slug}`} className="underline">View</Link></>}
                </p>
              </li>
            ))}
          </ul>
        ) : <Empty>No tracks yet.</Empty>}
      </section>
    </main>
  );
}
