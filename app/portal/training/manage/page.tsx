import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { editRights, loadModules, peopleNames, requireTrn, writableAreas } from "@/lib/training-server";
import { AREAS, shortDate, type ModuleRow } from "@/lib/training";
import NewModuleForm from "./NewModuleForm";
import { AreaChip, Empty, Flag, PageHead, faint, muted, panel, sectionTitle } from "../_components/ui";
import { TrnNav } from "../_components/nav";

export const metadata: Metadata = { title: "Write · Training" };

interface DraftInfo { module_id: string; dirty: boolean; updated_by: string | null; updated_at: string }

export default async function Manage() {
  const ctx = await requireTrn("/portal/training/manage", ["author", "publish"]);
  const sb = await createClient();
  const all = await loadModules(sb);
  const mods = all.filter((m) => { const r = editRights(ctx, m); return r.edit || r.publish; });
  const ids = mods.map((m) => m.id);
  const [{ data: drafts }, { data: prog }] = await Promise.all([
    sb.from("trn_module_drafts").select("module_id, dirty, updated_by, updated_at").in("module_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
    sb.from("trn_progress").select("module_id, status").in("module_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const d = new Map(((drafts ?? []) as DraftInfo[]).map((x) => [x.module_id, x]));
  const counts = new Map<string, { started: number; done: number }>();
  for (const p of prog ?? []) {
    const c = counts.get(p.module_id as string) ?? { started: 0, done: 0 };
    c.started++; if (p.status === "completed") c.done++;
    counts.set(p.module_id as string, c);
  }
  const names = await peopleNames(sb, [...mods.map((m) => m.review_requested_by), ...Array.from(d.values()).map((x) => x.updated_by)]);
  const review = mods.filter((m) => m.review_requested_at && editRights(ctx, m).publish);
  const groups: { title: string; rows: ModuleRow[]; empty?: string }[] = [
    { title: "Drafts", rows: mods.filter((m) => m.status === "draft"), empty: "No drafts. Start one above." },
    { title: "Published", rows: mods.filter((m) => m.status === "published") },
    { title: "Archived", rows: mods.filter((m) => m.status === "archived") },
  ];
  const areas = writableAreas(ctx, AREAS);

  const Row = ({ m }: { m: ModuleRow }) => {
    const x = d.get(m.id);
    const c = counts.get(m.id);
    return (
      <tr className="border-b border-[color:var(--p-border)] align-top">
        <td className="px-3 py-2">
          <Link href={`/portal/training/edit/${m.id}`} className="font-semibold text-[color:var(--p-text)] hover:underline">{m.title}</Link>
          <div className="mt-1 flex flex-wrap gap-1">
            {m.areas.map((a) => <AreaChip key={a} area={a} />)}
            {m.status === "published" && x?.dirty && <Flag tone="warn">Unpublished changes</Flag>}
            {m.review_requested_at && <Flag tone="info">In review</Flag>}
          </div>
        </td>
        <td className={`px-3 py-2 text-sm ${muted}`}>{x ? <>{shortDate(x.updated_at)}{x.updated_by ? <span className={faint}> · {names[x.updated_by]}</span> : null}</> : "–"}</td>
        <td className={`px-3 py-2 text-sm ${muted}`}>{m.published_at ? shortDate(m.published_at) : "–"}</td>
        <td className="px-3 py-2 text-sm tabular-nums">
          {c ? <Link href={`/portal/training/edit/${m.id}/learners`} className="text-[color:var(--p-accent)]">{c.done} done · {c.started - c.done} going</Link> : <span className={faint}>–</span>}
        </td>
        <td className="px-3 py-2 text-right text-sm">
          {m.status === "published" && <Link href={`/portal/training/m/${m.slug}`} className="text-[color:var(--p-accent)]">View</Link>}
        </td>
      </tr>
    );
  };

  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead eyebrowText="TRN · Write" title="Write modules">
        Write in the block editor, preview as a student, then publish. Learners only see what you publish.
        {!ctx.can("publish") && " You can write drafts; send them for review and a mentor or Lead publishes them."}
      </PageHead>
      <TrnNav active="manage" ctx={ctx} review={review.length} />

      {ctx.can("author") && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>New module</h2>
          {areas.length ? (
            <div className="mt-3"><NewModuleForm areas={areas} /></div>
          ) : <p className={`mt-2 text-sm ${muted}`}>You don&apos;t have an area to write in yet. Ask a Lead to give you one in Training → Areas.</p>}
        </section>
      )}

      {review.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Waiting for your review</h2>
          <div className="mt-3 grid gap-2">
            {review.map((m) => (
              <Link key={m.id} href={`/portal/training/edit/${m.id}`} className={`${panel} block no-underline hover:border-[color:var(--p-border-strong)]`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <b className="text-[color:var(--p-text)]">{m.title}</b>
                  <span className={`text-xs ${muted}`}>from {names[m.review_requested_by ?? ""] ?? "someone"} · {shortDate(m.review_requested_at)}</span>
                </div>
                {m.review_note && <p className={`mt-1 text-sm ${muted}`}>“{m.review_note}”</p>}
              </Link>
            ))}
          </div>
        </section>
      )}

      {groups.map((g) => (g.rows.length || g.empty) && (
        <section key={g.title} className="mt-8">
          <h2 className={sectionTitle}>{g.title} <span className={`text-sm font-normal ${faint}`}>{g.rows.length || ""}</span></h2>
          {g.rows.length ? (
            <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[color:var(--p-border-strong)] font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                    <th className="px-3 py-2">Module</th><th className="px-3 py-2">Last edit</th><th className="px-3 py-2">Published</th><th className="px-3 py-2">Learners</th><th />
                  </tr>
                </thead>
                <tbody>{g.rows.map((m) => <Row key={m.id} m={m} />)}</tbody>
              </table>
            </div>
          ) : <div className="mt-3"><Empty>{g.empty}</Empty></div>}
        </section>
      ))}
    </main>
  );
}
