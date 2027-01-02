import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { copyIn, fileName, moveTo, trash, upload } from "@/lib/drive-io";
import { driveToken, findOrMakeFolder, folderAlive } from "@/lib/events-drive";
import { remove, s3Enabled, signedUrls } from "@/lib/files";
import { METHODS, ROUNDS } from "@/lib/funding";
import { createAdminClient } from "@/utils/supabase/admin";

// Uploads of Training, Grants & Sponsors, Purchases, Finances, Checklists and quick polls. They live in Google Drive, in the folders a Lead picked in Documentation's
// settings. The apps keep using the path they always had; the app_files table says which Drive file that is. A path
// that isn't in the table is still in Supabase, and the background job moves it over.

export type AppBucket = "training" | "funding" | "purchases" | "finance" | "checklists" | "polls";
type Admin = ReturnType<typeof createAdminClient>;
type Place = { who: "open" | "some" | "team"; grp: string; dirs: string[]; pre?: string | null };
export type Roots = { open: string; some: string };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** View links by path. Files this person may not open are left out. */
export async function appFileUrls(sb: SupabaseClient, bucket: AppBucket, paths: (string | null | undefined)[], seconds: number): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter((p): p is string => !!p)));
  if (!unique.length) return {};
  const { data } = await sb.rpc("app_file_ids", { p_bucket: bucket, p_paths: unique });
  const out = Object.fromEntries(((data ?? []) as { path: string; id: string }[]).map((f) => [f.path, `/api/files/${f.id}`]));
  const rest = unique.filter((p) => !out[p]);
  return rest.length ? { ...await signedUrls(sb, bucket, rest, seconds), ...out } : out;
}

export async function appRoots(admin: Admin): Promise<Roots> {
  const { data: s } = await admin.from("doc_settings").select("copies_dir, private_dir").maybeSingle();
  return { open: (s?.copies_dir as string | null) ?? "root", some: (s?.private_dir as string | null) ?? "root" };
}

/** The Drive folder a file belongs in, made if it's missing. Files of one lesson or record stay together, even after it's renamed. */
export async function appFileDir(admin: Admin, token: string, bucket: AppBucket, path: string, roots: Roots): Promise<{ root: string; dir: string; grp: string; name: string }> {
  const { data, error } = await admin.rpc("app_file_place", { p_bucket: bucket, p_path: path });
  const p = data as Place | null;
  if (error || !p) throw new Error(error?.message ?? "What this file belongs to isn't there any more.");
  const name = p.pre ? `${fileName(p.pre)} - ${appFileName(path)}` : appFileName(path);
  const root = p.who === "team" ? "root" : roots[p.who];
  const { data: had } = await admin.from("app_files").select("dir").eq("grp", p.grp).eq("root", root).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (had && (await folderAlive(token, had.dir as string))) return { root, dir: had.dir as string, grp: p.grp, name };
  let dir = root;
  for (const n of root === "root" ? ["Portal files", ...p.dirs] : p.dirs) dir = await findOrMakeFolder(token, fileName(n), dir);
  return { root, dir, grp: p.grp, name };
}

/** A path's own name: without the random letters in front. */
export const appFileName = (path: string) => path.split("/").pop()!.replace(/^[0-9a-f]{8}-[0-9a-f-]{27}-/, "") || "file";

/** May this person remove this file? Ask before changing the record it's on, because that can take the right away. */
export async function mayRemove(sb: SupabaseClient, bucket: AppBucket, path: string | null | undefined): Promise<boolean> {
  return !!path && (await sb.rpc("file_can", { p_bucket: bucket, p_name: path, p_op: "delete" })).data === true;
}

/** Removes one file, wherever it is: Drive's trash, or Supabase. Check mayRemove() first. */
export async function dropAppFile(bucket: AppBucket, path: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: f } = await admin.from("app_files").select("id, drive_id").eq("bucket", bucket).eq("path", path).maybeSingle();
    if (!f) { await remove(admin, bucket, [path]); return; }
    await trash(await driveToken(), f.drive_id as string);
    await admin.from("app_files").delete().eq("id", f.id as string);
  } catch (e) { console.error("A removed file is still stored:", e); }
}

/** Puts the files of a lesson or purchase in Drive's trash when it is deleted. */
export async function dropAppFiles(bucket: AppBucket, prefix: string): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin.from("app_files").select("id, drive_id").eq("bucket", bucket).like("path", `${prefix}/%`).limit(1000);
  if (!data?.length) return;
  const token = await driveToken();
  await Promise.all(data.map((f) => trash(token, f.drive_id as string)));
  await admin.from("app_files").delete().in("id", data.map((f) => f.id as string));
}

// ---------------------------------------------------------------- the background job's part
/** Moves files that are in the wrong folder, and what's still in Supabase. `more` = it ran out of time. */
export async function tidyAppFiles(admin: Admin, token: string, until: number): Promise<{ moved: number; more: boolean; error?: string }> {
  const roots = await appRoots(admin);
  let moved = 0, error: string | undefined;
  const { data: wrong } = await admin.rpc("app_files_misplaced", { p_open: roots.open, p_some: roots.some });
  for (const f of (wrong ?? []) as { id: string; bucket: AppBucket; path: string; drive_id: string; dir: string }[]) {
    if (Date.now() > until) return { moved, more: true, error };
    try {
      const to = await appFileDir(admin, token, f.bucket, f.path, roots);
      await moveTo(token, f.drive_id, f.dir, to.dir);
      await admin.from("app_files").update({ root: to.root, dir: to.dir }).eq("id", f.id);
      moved++;
    } catch (e) { error = `An uploaded file couldn't be moved in Drive: ${msg(e)}`; }
  }
  if (s3Enabled()) return { moved, more: false, error };  // Files are on the team's own storage, not in Supabase.
  const skip: string[] = [];
  while (skip.length < 5) {
    const { data, error: e1 } = await admin.rpc("app_old_files", { p_skip: skip, p_limit: 10 });
    if (e1) return { moved, more: false, error: e1.message };
    const old = (data ?? []) as { bucket: AppBucket; path: string }[];
    if (!old.length) break;
    for (const { bucket, path } of old) {
      if (Date.now() > until) return { moved, more: true, error };
      try {
        const { data: had } = await admin.from("app_files").select("id").eq("bucket", bucket).eq("path", path).maybeSingle();
        if (!had) {
          const { root, dir, grp, name } = await appFileDir(admin, token, bucket, path, roots);
          const f = await copyIn(token, (await signedUrls(admin, bucket, [path], 300))[path], name, dir);
          const { error: e2 } = await admin.from("app_files").insert({ bucket, path, grp, drive_id: f.id, name, mime: f.mime, size: f.size, root, dir });
          if (e2) { await trash(token, f.id); throw new Error(e2.message); }
        }
        const { error: e3 } = await remove(admin, bucket, [path]);
        if (e3) throw new Error(e3.message);
        moved++;
      } catch (e) { skip.push(`${bucket}/${path}`); error = `${appFileName(path)} couldn't be moved from Supabase to Drive: ${msg(e)}`; }
    }
  }
  return { moved, more: false, error };
}

// ---------------------------------------------------------------- sponsor write-ups
const esc = (s: unknown) => String(s ?? "").replace(/([\\`*_[\]<>#])/g, "\\$1");
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric" }) : "");
const named = (list: readonly { key: string; label: string }[], k: string) => list.find((x) => x.key === k)?.label ?? k;

/** What's written on one grant or sponsorship, as Markdown. Amounts, contacts and private notes are left out, because fewer people may see those. */
async function writeUp(admin: Admin, id: string): Promise<{ name: string; md: string } | null> {
  const [{ data: i }, { data: qs }, { data: subs }, { data: r }] = await Promise.all([
    admin.from("funding_items").select("title, season, funders(name), funding_statuses(label)").eq("id", id).maybeSingle(),
    admin.from("funding_responses").select("prompt, answer, stage").eq("item_id", id).order("sort"),
    admin.from("funding_submissions").select("round, submitted_at, method, reference, answers, notes").eq("item_id", id).order("submitted_at"),
    admin.from("funding_retros").select("went_well, change_next, tips_next_year").eq("item_id", id).maybeSingle(),
  ]);
  if (!i || !(qs?.length || subs?.length || r)) return null;
  const one = (x: unknown) => (Array.isArray(x) ? x[0] : x) as { name?: string; label?: string } | null;
  const link = `${(process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "")}/portal/sponsors/items/${id}`;
  const out = [`<!-- This is a copy. Changes made here don't go back to the portal. Edit it at ${link} -->`, `# ${esc(i.title)}`, `${esc(one(i.funders)?.name)}, ${i.season}. Status: ${esc(one(i.funding_statuses)?.label)}`];
  const answers = (rows: { prompt?: string; answer?: string; stage?: string }[], h: string) => rows.map((q) => `${h} ${esc(q.prompt?.replace(/\s+/g, " "))}\n\n${q.answer?.trim() ? esc(q.answer.trim()) : "*No answer yet*"}${q.stage && q.stage !== "final" ? `\n\n*${q.stage === "review" ? "In review" : "Draft"}*` : ""}`);
  if (qs?.length) out.push("## Answers", ...answers(qs, "###"));
  for (const s of subs ?? []) {
    out.push(`## Sent ${day(s.submitted_at as string)}: ${named(ROUNDS, s.round as string)}`, [named(METHODS, s.method as string), s.reference && `Reference: ${esc(s.reference)}`].filter(Boolean).join(". "));
    for (const n of (s.notes ?? []) as { text?: string }[]) if (n.text) out.push(esc(n.text));
    if ((s.answers as unknown[] | null)?.length) out.push("### What was sent", ...answers(s.answers as { prompt?: string; answer?: string }[], "####"));
  }
  if (r) for (const [h, t] of [["What went well", r.went_well], ["What to change", r.change_next], ["Tips for next year", r.tips_next_year]]) if (t) out.push(`## ${h}`, esc(t));
  return { name: `${fileName(`${i.title} write-up`)}.md`, md: `${out.join("\n\n")}\n` };
}

/** Saves a copy of each record whose write-up changed, beside its files. Waits until a Lead picks the private folder. */
export async function saveWriteUps(admin: Admin, token: string, until: number): Promise<{ saved: number; error?: string }> {
  const roots = await appRoots(admin), failed: string[] = [];
  let saved = 0, error: string | undefined;
  if (roots.some === "root") return { saved };
  while (Date.now() < until && failed.length < 3) {
    let q = admin.from("funding_copies").select("item_id, file_id, root, dir").eq("todo", true).limit(1);
    if (failed.length) q = q.not("item_id", "in", `(${failed.join(",")})`);
    const { data: c } = await q.maybeSingle();
    if (!c) break;
    const id = c.item_id as string;
    // Cleared first, so a change made while this runs marks it again.
    await admin.from("funding_copies").update({ todo: false }).eq("item_id", id);
    try {
      const w = await writeUp(admin, id), to = await appFileDir(admin, token, "funding", `items/${id}/x`, roots);
      const same = c.file_id && c.root === to.root && (await folderAlive(token, c.file_id as string)) ? (c.file_id as string) : undefined;
      if (c.file_id && (!same || !w)) await trash(token, c.file_id as string);
      if (same && w && c.dir !== to.dir) await moveTo(token, same, c.dir as string, to.dir);
      const file = w ? await upload(token, same ? { name: w.name } : { name: w.name, parents: [to.dir] }, "text/markdown; charset=UTF-8", w.md, same) : null;
      await admin.from("funding_copies").update({ file_id: file, root: to.root, dir: to.dir, saved_at: new Date().toISOString() }).eq("item_id", id);
      saved++;
    } catch (e) {
      failed.push(id); error = `A sponsor write-up couldn't be saved to Drive: ${msg(e)}`;
      await admin.from("funding_copies").update({ todo: true }).eq("item_id", id);
    }
  }
  return { saved, error };
}

