import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { editRights, peopleNames, requireTrn } from "@/lib/training-server";
import { MODULE_COLS, type ModuleRow } from "@/lib/training";
import { restoreVersion } from "../../../actions";
import { Empty, PageHead, btnSmall, errorBox, faint, muted } from "../../../_components/ui";
import { TrnNav } from "../../../_components/nav";

export const metadata: Metadata = { title: "Version history · Training" };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

export default async function History({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/edit/${id}/history`, ["author", "publish"]);
  const sb = await createClient();
  const { data: row } = await sb.from("trn_modules").select(MODULE_COLS).eq("id", id).maybeSingle();
  const m = row as ModuleRow | null;
  if (!m) notFound();
  const rights = editRights(ctx, m);
  if (!rights.edit && !rights.publish) notFound();
  const { data } = await sb.from("trn_module_versions").select("id, version, note, published_by, published_at, sections:content->sections").eq("module_id", id).order("version", { ascending: false });
  const versions = data ?? [];
  const names = await peopleNames(sb, versions.map((v) => v.published_by as string | null));

  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <Link href={`/portal/training/edit/${id}`} className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Back to the editor</Link>
      <PageHead eyebrowText="TRN · Version history" title={m.title}>
        Every publish is kept. Restoring a version copies it into your draft; publish again to make it live.
      </PageHead>
      <TrnNav active="manage" ctx={ctx} />
      {sp.error && <p className={`${errorBox} mt-4`}>{sp.error}</p>}
      {versions.length ? (
        <ol className="mt-6 grid gap-2">
          {versions.map((v) => (
            <li key={v.id as string} className="portal-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-3">
              <div>
                <b className="text-[color:var(--p-text)]">Version {v.version as number}</b>
                {v.id === m.published_version_id && <span className="ml-2 rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 font-mono text-[0.6rem] uppercase text-[color:var(--p-accent)]">Live</span>}
                <div className={`text-sm ${muted}`}>
                  {when(v.published_at as string)} · {names[v.published_by as string] ?? "someone"} · {Array.isArray(v.sections) ? v.sections.length : 0} sections
                </div>
                {v.note && <div className={`text-sm ${faint}`}>“{v.note as string}”</div>}
              </div>
              {rights.edit && (
                <form action={restoreVersion.bind(null, id, v.id as string)}>
                  <button type="submit" className={btnSmall}>Restore as draft</button>
                </form>
              )}
            </li>
          ))}
        </ol>
      ) : <div className="mt-6"><Empty>Not published yet. Versions appear here each time you publish.</Empty></div>}
    </main>
  );
}
