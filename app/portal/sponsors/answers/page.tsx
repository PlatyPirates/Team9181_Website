import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireFunding, pendingCounts } from "@/lib/funding-server";
import { TOPICS, countWords, seasonLabel } from "@/lib/funding";
import { PageHead, SponsorsNav, btnSmall, faint, inputBase, linkCls, muted, panel } from "../_components/ui";
import UseAnswer from "./UseAnswer";

export const metadata: Metadata = { title: "Answer Library · Grants & Sponsors" };

export default async function AnswersPage({ searchParams }: { searchParams: Promise<{ q?: string; topic?: string; for?: string; all?: string }> }) {
  const ctx = await requireFunding("/portal/sponsors/answers");
  const sp = await searchParams;
  const sb = await createClient();
  const q = (sp.q ?? "").trim().slice(0, 100);
  let query = sb.from("funding_responses")
    .select("id, item_id, prompt, answer, limit_value, limit_unit, stage, topics, in_bank, updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (sp.all !== "1") query = query.eq("in_bank", true);
  if (q) {
    const safe = q.replace(/[%,()]/g, " ");
    query = query.or(`prompt.ilike.%${safe}%,answer.ilike.%${safe}%`);
  }
  if (sp.topic && TOPICS.includes(sp.topic)) query = query.contains("topics", [sp.topic]);
  const [{ data }, counts] = await Promise.all([query, pendingCounts(ctx)]);
  const rows = data ?? [];
  const itemIds = Array.from(new Set(rows.map((r) => r.item_id as string)));
  const { data: items } = itemIds.length
    ? await sb.from("funding_items").select("id, title, season, funder_id, funders(name)").in("id", itemIds)
    : { data: [] };
  const itemBy = new Map((items ?? []).map((i) => [i.id as string, i as unknown as { id: string; title: string; season: string; funders: { name: string } | null }]));
  let target: { id: string; title: string } | null = null;
  if (sp.for && /^[0-9a-f-]{36}$/i.test(sp.for)) {
    const [{ data: t }, { data: can }] = await Promise.all([
      sb.from("funding_items").select("id, title").eq("id", sp.for).maybeSingle(),
      sb.rpc("funding_can_edit_item", { item: sp.for }),
    ]);
    if (t && can) target = { id: t.id as string, title: t.title as string };
  }
  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (sp.topic) p.set("topic", sp.topic);
    if (sp.for) p.set("for", sp.for);
    if (sp.all) p.set("all", sp.all);
    for (const [k, v] of Object.entries(extra)) { if (v) p.set(k, v); else p.delete(k); }
    return `/portal/sponsors/answers?${p.toString()}`;
  };

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="GRN · Grants & Sponsors" title="Answer Library">
        Final answers from past applications, searchable. Start a new application from what worked before.
      </PageHead>
      <SponsorsNav active="answers" can={ctx.can} pending={counts.suggestions + counts.requests + counts.listings} />

      {target && (
        <p className="mt-4 rounded-lg border border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] p-3 text-sm">
          Picking an answer for <Link href={`/portal/sponsors/items/${target.id}`} className={linkCls}>{target.title}</Link>. &ldquo;Use this&rdquo; copies it there as a draft.
        </p>
      )}

      <form className="mt-5 flex flex-wrap items-center gap-2" action="/portal/sponsors/answers">
        <input name="q" defaultValue={q} placeholder="Search questions and answers" aria-label="Search" className={`${inputBase} min-w-[220px] flex-1`} />
        {sp.topic && <input type="hidden" name="topic" value={sp.topic} />}
        {sp.for && <input type="hidden" name="for" value={sp.for} />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="all" value="1" defaultChecked={sp.all === "1"} /> Include answers not in the library</label>
        <button className={btnSmall}>Search</button>
      </form>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Link href={keep({ topic: "" })} className={`rounded-full border px-2.5 py-0.5 text-xs ${!sp.topic ? "border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)]"}`}>All topics</Link>
        {TOPICS.map((t) => (
          <Link key={t} href={keep({ topic: t })} className={`rounded-full border px-2.5 py-0.5 text-xs ${sp.topic === t ? "border-transparent bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)]"}`}>{t}</Link>
        ))}
      </div>

      <p className={`mt-4 text-xs ${muted}`}>{rows.length} answer{rows.length === 1 ? "" : "s"}{rows.length === 100 ? " (showing the newest 100)" : ""}</p>
      <ul className="mt-2 flex flex-col gap-3">
        {rows.length === 0 && <li className={`${panel} text-sm ${muted}`}>Nothing yet. On an application&apos;s Work tab, tick &ldquo;Add to the Answer Library&rdquo; on answers worth reusing.</li>}
        {rows.map((r) => {
          const it = itemBy.get(r.item_id as string);
          const unit = r.limit_unit as string;
          const used = unit === "words" ? countWords(r.answer as string) : (r.answer as string).length;
          return (
            <li key={r.id as string} className={panel}>
              <div className={`flex flex-wrap items-center gap-2 text-xs ${muted}`}>
                {it && <Link href={`/portal/sponsors/items/${it.id}`} className={linkCls}>{it.funders?.name ?? ""} · {it.title} · {seasonLabel(it.season)}</Link>}
                {(r.topics as string[]).map((t) => <span key={t} className="rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5">{t}</span>)}
                <span className={`font-mono ${faint}`}>{used.toLocaleString()} {unit === "words" ? "words" : "chars"}{r.limit_value ? ` / ${(r.limit_value as number).toLocaleString()}` : ""}</span>
                {!r.in_bank && <span className={faint}>not in library · {r.stage as string}</span>}
              </div>
              <p className="mt-2 font-semibold">{r.prompt as string}</p>
              <details className="mt-1 text-sm">
                <summary className={`cursor-pointer ${muted}`}>{(r.answer as string).slice(0, 220)}{(r.answer as string).length > 220 ? "…" : ""}</summary>
                <p className="mt-2 whitespace-pre-wrap">{r.answer as string}</p>
              </details>
              {target && target.id !== r.item_id && <div className="mt-2"><UseAnswer itemId={target.id} sourceId={r.id as string} /></div>}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
