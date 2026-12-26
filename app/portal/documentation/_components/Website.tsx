"use client";
// What has been approved for the public season pages, and the photos to look at first.
import Link from "next/link";
import type { DocRow, PhotoList } from "@/lib/docs";
import { rpc } from "@/lib/inventory-client";
import { DocLine, Empty, dot, useUrls } from "./bits";
import { Page, useLoad, useSave } from "./shell";
import { btnGhost, btnSmall, card, errorBox, muted, waitText } from "./ui";

type SiteDoc = DocRow & { site_by: string | null; site_at: string | null; newer: boolean };

export function Website() {
  return <Page title="Website" sub="Approve what the public season pages may show. Those pages aren't built yet, so nothing here is public now." need="website"><Inner /></Page>;
}

function Strip({ title, note, site, empty }: { title: string; note: string; site: "todo" | "on"; empty: string }) {
  const { data, err } = useLoad(`site:${site}`, () => rpc<PhotoList>("doc_media", { p: { site, limit: 6, offset: 0 } }));
  const urls = useUrls((data?.rows ?? []).map((p) => p.thumb));
  return (
    <section className={`${card} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="!m-0 font-display !text-lg font-bold text-[color:var(--t-title)]">{title}{data && ` (${data.total})`}</h2>{!!data?.total && <Link href={`/portal/documentation/media?site=${site}`} className={btnGhost}>{site === "todo" ? "Review them" : "See them all"}</Link>}</div>
      <p className={`!mb-3 mt-1 text-[13.5px] ${muted}`}>{note}</p>
      {err && <p className={errorBox}>{err}</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{data?.rows.map((p) => <Link key={p.id} href={`/portal/documentation/d/${p.code}`} aria-label={p.title} className="block aspect-[4/3] overflow-hidden rounded-lg bg-[color:var(--t-chip)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private file with a link that changes every hour */}
        {p.thumb && urls[p.thumb] && <img src={urls[p.thumb]} alt="" className="size-full object-cover" />}</Link>)}</div>
      {data && !data.total && <p className={`!mb-0 text-sm ${muted}`}>{empty}</p>}
    </section>
  );
}

function Inner() {
  const { data, err, reload } = useLoad("site-docs", () => rpc<SiteDoc[]>("doc_site_docs"));
  const { save, busy, mark } = useSave();
  return (
    <div className="max-w-4xl space-y-5">
      <Strip site="todo" title="Photos to review" note="These are marked OK to share but not approved for the website. In Media, use Select to approve several at once." empty="Nothing is waiting." />
      <Strip site="on" title="Approved photos and video" note="Ready for the season pages." empty="None yet." />
      <section className={`${card} overflow-hidden`}>
        <div className="p-4"><h2 className="!m-0 font-display !text-lg font-bold text-[color:var(--t-title)]">Approved docs{data && ` (${data.length})`}</h2><p className={`!mb-0 mt-1 text-[13.5px] ${muted}`}>To approve one, open it and use “Show on website”.</p>{mark}</div>
        {err && <p className={errorBox}>{err}</p>}
        <ul className="!m-0 !list-none border-t border-[color:var(--t-row-line)] !p-0">{data?.map((d) => <DocLine key={d.id} d={d} star={false} sub={<>{dot(d.site_by && `Approved by ${d.site_by}`, d.site_at && new Date(d.site_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }))}{d.newer && <span className={`font-semibold ${waitText}`}> · Changed since</span>}</>}
          right={<span className="relative z-10 flex gap-2">{d.newer && <button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_site", { p_ids: [d.id], p_on: true, p_release: false }); await reload(); }, "✓ Approved")}>Approve again</button>}<button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_site", { p_ids: [d.id], p_on: false, p_release: false }); await reload(); }, "✓ Taken back")}>Take back</button></span>} />)}</ul>
        {data && !data.length && <Empty>None yet.</Empty>}
      </section>
    </div>
  );
}
