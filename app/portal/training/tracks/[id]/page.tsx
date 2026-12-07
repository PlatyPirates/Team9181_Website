import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { loadModules, requireTrn, writableAreas } from "@/lib/training-server";
import { AREAS, badgeEmoji, type BadgeRow, type TrackItem, type TrackRow } from "@/lib/training";
import { PageHead, errorBox } from "../../_components/ui";
import { TrnNav } from "../../_components/nav";
import TrackEditor from "./TrackEditor";

export const metadata: Metadata = { title: "Edit track · Training" };

export default async function EditTrack({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/tracks/${id}`, "publish");
  const sb = await createClient();
  const [{ data: t }, { data: items }, { data: can }, mods, { data: badges }] = await Promise.all([
    sb.from("trn_tracks").select("*").eq("id", id).maybeSingle(),
    sb.from("trn_track_items").select("*").eq("track_id", id).order("position"),
    sb.rpc("trn_can_manage_track", { tr: id }),
    loadModules(sb, { status: ["published"] }),
    sb.from("trn_badges").select("*").order("name"),
  ]);
  if (!t) notFound();
  const track = t as TrackRow;
  const areaOptions = [...writableAreas(ctx, AREAS), ...track.areas.filter((a) => !writableAreas(ctx, AREAS).some((o) => o.value === a)).map((a) => AREAS.find((x) => x.value === a) ?? { value: a, label: a })];
  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <Link href="/portal/training/tracks" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Tracks</Link>
      <PageHead eyebrowText="TRN · Track" title={track.title} />
      <TrnNav active="tracks" ctx={ctx} />
      {sp.error && <p className={`${errorBox} mt-4`}>{sp.error}</p>}
      <TrackEditor track={track} items={(items ?? []) as TrackItem[]} readOnly={!can}
        modules={mods.map((m) => ({ id: m.id, title: m.title, areas: m.areas }))} areaOptions={areaOptions}
        badges={((badges ?? []) as BadgeRow[]).map((b) => ({ id: b.id, name: b.name, emoji: badgeEmoji(b.icon) }))} />
    </main>
  );
}
