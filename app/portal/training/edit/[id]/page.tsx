import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { editRights, peopleNames, requireTrn, resolveEmbeds, signPaths, writableAreas } from "@/lib/training-server";
import { AREAS, MODULE_COLS, cleanDraft, uploadPaths, type ModuleRow } from "@/lib/training";
import Editor from "./Editor";
import { siteIsLean } from "@/lib/cpu-meter";

export const metadata: Metadata = { title: "Edit module · Training" };

export default async function EditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ restored?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireTrn(`/portal/training/edit/${id}`, ["author", "publish"]);
  const sb = await createClient();
  const { data: row } = await sb.from("trn_modules").select(MODULE_COLS).eq("id", id).maybeSingle();
  const m = row as ModuleRow | null;
  if (!m) notFound();
  const rights = editRights(ctx, m);
  if (!rights.edit && !rights.publish) notFound();

  // Check the lock without taking it if someone else holds it.
  const [{ data: d }, lock, { data: others }] = await Promise.all([
    sb.from("trn_module_drafts").select("draft, dirty").eq("module_id", id).maybeSingle(),
    sb.rpc("trn_lock", { mod: id, force: false }),
    sb.from("trn_modules").select("id, title").eq("status", "published").neq("id", id).order("title"),
  ]);
  const draft = cleanDraft(d?.draft, id);
  await resolveEmbeds(sb, draft.sections);
  const urls = await signPaths(sb, uploadPaths(draft.sections, draft.meta.cover));
  const [names, lean] = await Promise.all([peopleNames(sb, [m.review_requested_by]), siteIsLean()]);

  return (
    <main className="mx-auto max-w-[1500px] px-4 py-8 sm:px-6">
      <Link href="/portal/training/manage" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Write modules</Link>
      <h1 className="mt-1 font-display text-3xl font-extrabold text-[color:var(--p-text)]">{draft.meta.title}</h1>
      <Editor
        moduleId={m.id}
        slug={m.slug}
        status={m.status}
        hasPublished={!!m.published_version_id}
        initialDraft={draft}
        initialUrls={urls}
        lockedBy={lock.error ? null : ((lock.data as string | null) ?? null)}
        canPublish={rights.publish}
        unpublishedChanges={!!d?.dirty && !!m.published_version_id}
        review={m.review_requested_at ? { by: names[m.review_requested_by ?? ""] ?? "someone", at: m.review_requested_at, note: m.review_note } : null}
        areaOptions={writableAreas(ctx, AREAS)}
        prereqOptions={(others ?? []).map((o) => ({ id: o.id as string, title: o.title as string }))}
        uploadMb={ctx.uploadMb}
        lean={lean}
        notice={sp.restored ? "That version is now your draft. Publish to make it live again." : undefined}
      />
    </main>
  );
}
