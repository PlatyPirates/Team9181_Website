import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { GoogleError } from "@/lib/calendar/google";
import { createAdminClient } from "@/utils/supabase/admin";
import { DOC_BUCKET, SECTIONS, TYPES, docHref, label, seasonLabel, type Rich } from "@/lib/docs";
import { frontMatter, picturesIn, toMarkdown } from "@/lib/docs-markdown";
import { fileText, sheetText, tidyText } from "@/lib/docs-text";
import { drive, driveRow, driveToken, findOrMakeFolder, folderAlive } from "@/lib/events-drive";
import { remove, s3Enabled, signedUrls } from "@/lib/files";

// Documentation's side of Google Drive: keeps the index in step with the folders a Lead turned on, reads the words
// inside Google files, keeps the photos and videos of portal pages, and saves a Markdown copy of every page.
// It uses the team Google account connected in Team Events. Everything stops at a deadline and picks up where it left
// off, so it fits in the background job and in the "Look now" button.

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
// The location saved inside a photo is never asked for.
const FIELDS = "id,name,mimeType,size,parents,md5Checksum,webViewLink,createdTime,modifiedTime,trashed,imageMediaMetadata(width,height,time),videoMediaMetadata(width,height,durationMillis),lastModifyingUser(displayName)";

type Admin = ReturnType<typeof createAdminClient>;
interface GFile {
  id: string; name: string; mimeType: string; size?: string; parents?: string[]; md5Checksum?: string; webViewLink?: string; createdTime?: string; modifiedTime?: string; trashed?: boolean;
  imageMediaMetadata?: { width?: number; height?: number; time?: string }; videoMediaMetadata?: { width?: number; height?: number; durationMillis?: string }; lastModifyingUser?: { displayName?: string };
}

const enc = encodeURIComponent;
/** Kinds of photo a browser can show as they are. */
export const WEB_PHOTO = /^image\/(jpeg|png|webp|gif)$/;
const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function ask<T>(admin: Admin, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Without the portal's own files: a page's text, photos and videos can sit in a folder that Documentation shows, and the page itself is what people should find. */
async function notOurs(admin: Admin, files: GFile[]): Promise<GFile[]> {
  const ours = new Set<string>();
  for (let i = 0; i < files.length; i += 100) {
    const ids = files.slice(i, i + 100).map((f) => f.id);
    const [a, b] = await Promise.all([admin.from("doc_copies").select("file_id").in("file_id", ids), admin.from("doc_files").select("drive_id").in("drive_id", ids)]);
    if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
    for (const x of a.data) ours.add(x.file_id as string);
    for (const x of b.data) ours.add(x.drive_id as string);
  }
  return files.filter((f) => !ours.has(f.id));
}

/** A Drive file in the shape doc_ingest() reads. */
function row(f: GFile) {
  // Cameras write "2026:03:14 14:10:00", in local time.
  const t = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(f.imageMediaMetadata?.time ?? "");
  const pic = f.imageMediaMetadata ?? f.videoMediaMetadata, ms = Number(f.videoMediaMetadata?.durationMillis);
  return {
    id: f.id, name: f.name.trim() || "Untitled", mime: f.mimeType, size: f.size ? Number(f.size) : null, parent: f.parents?.[0] ?? null, md5: f.md5Checksum ?? null, link: f.webViewLink ?? null,
    taken: t && t[1] !== "0000" ? `${t[1]}-${t[2]}-${t[3]}T${t[4]}` : null, width: pic?.width ?? null, height: pic?.height ?? null, seconds: ms > 0 ? Math.round(ms / 1000) : null,
    created: f.createdTime ?? null, modified: f.modifiedTime ?? null, who: f.lastModifyingUser?.displayName ?? null,
  };
}

// ---------------------------------------------------------------- finding files
/** Ask Google what changed since last time, one question per Shared drive. */
async function readChanges(admin: Admin, token: string, until: number): Promise<number> {
  const { data: folders } = await admin.from("doc_folders").select("drive_id, shared_drive, name");
  const { data: marks } = await admin.from("doc_drives").select("id, token");
  const roots = new Set((folders ?? []).map((f) => f.drive_id as string));
  let n = 0, moved = false;
  for (const d of new Set((folders ?? []).map((f) => (f.shared_drive as string | null) ?? "user"))) {
    const where = d === "user" ? "" : `&driveId=${enc(d)}`;
    let page = (marks ?? []).find((m) => m.id === d)?.token as string | undefined;
    if (!page) {
      page = (await drive<{ startPageToken: string }>(token, "GET", `/changes/startPageToken?fields=startPageToken${where}`)).startPageToken;
      await admin.from("doc_drives").upsert({ id: d, token: page });
      continue;
    }
    while (Date.now() < until) {
      type Page = { changes?: { fileId?: string; removed?: boolean; file?: GFile }[]; nextPageToken?: string; newStartPageToken?: string };
      let r: Page;
      try {
        r = await drive<Page>(token, "GET", `/changes?pageToken=${enc(page)}&pageSize=200&includeItemsFromAllDrives=true&includeRemoved=true&fields=nextPageToken,newStartPageToken,changes(fileId,removed,file(${FIELDS}))${where}`);
      } catch (e) {
        // Google forgets very old markers. Start fresh and read every folder again.
        if (!(e instanceof GoogleError) || ![400, 404, 410].includes(e.status)) throw e;
        await admin.from("doc_drives").delete().eq("id", d);
        await admin.from("doc_dirs").update({ crawled_at: null }).not("id", "is", null);
        break;
      }
      const files: GFile[] = [], gone: string[] = [], dirs: GFile[] = [];
      for (const c of r.changes ?? []) {
        if (!c.fileId) continue;
        if (c.removed || !c.file || c.file.trashed) gone.push(c.fileId);
        else (c.file.mimeType === FOLDER ? dirs : files).push(c.file);
      }
      if (dirs.length || gone.length) moved = (await placeDirs(admin, dirs, gone, roots)) || moved;
      if (gone.length) await admin.from("doc_items").update({ gone_at: new Date().toISOString() }).in("drive_id", gone).is("gone_at", null);
      if (files.length) { n += files.length; await ask(admin, "doc_ingest", { p: (await notOurs(admin, files)).map(row) }); }
      const next: string | undefined = r.nextPageToken ?? r.newStartPageToken;
      if (next) { await admin.from("doc_drives").upsert({ id: d, token: next }); page = next; }
      if (!r.nextPageToken) break;
    }
  }
  if (moved) await ask(admin, "doc_relocate");
  return n;
}

/** New, renamed, moved and deleted folders. True when files may have moved in or out. */
async function placeDirs(admin: Admin, dirs: GFile[], gone: string[], roots: Set<string>): Promise<boolean> {
  const ids = [...new Set([...dirs.flatMap((d) => [d.id, d.parents?.[0] ?? ""]), ...gone])].filter(Boolean);
  const { data } = await admin.from("doc_dirs").select("id, parent, name").in("id", ids);
  const have = new Map((data ?? []).map((d) => [d.id as string, d as { id: string; parent: string | null; name: string }]));
  let moved = false;
  const lost = gone.filter((g) => have.has(g));
  if (lost.length) { await admin.from("doc_dirs").delete().in("id", lost); moved = true; }
  for (const d of dirs) {
    const parent = d.parents?.[0] ?? null, old = have.get(d.id), root = roots.has(d.id);
    if (!old && !root && !(parent && have.has(parent))) continue;
    if (old && old.name === d.name && (root || old.parent === parent)) continue;
    // A folder that was moved here has things in it already, so it's read; a renamed one only needs its new name.
    await admin.from("doc_dirs").upsert({ id: d.id, parent, name: d.name.slice(0, 200), ...(old ? {} : { crawled_at: null }) });
    if (root) await admin.from("doc_folders").update({ name: d.name.slice(0, 200) }).eq("drive_id", d.id);
    have.set(d.id, { id: d.id, parent, name: d.name });
    moved = true;
  }
  return moved;
}

/** Read folders nobody has read yet: a newly added one, and every folder inside it. */
async function readFolders(admin: Admin, token: string, until: number): Promise<number> {
  let n = 0;
  while (Date.now() < until) {
    const { data } = await admin.from("doc_dirs").select("id").is("crawled_at", null).limit(4);
    if (!data?.length) break;
    await Promise.all(data.map(async ({ id }) => {
      const inside: GFile[] = [];
      let page = "";
      try {
        do {
          const q = `'${(id as string).replace(/'/g, "\\'")}' in parents and trashed = false`;
          const r = await drive<{ files?: GFile[]; nextPageToken?: string }>(token, "GET", `/files?q=${enc(q)}&fields=nextPageToken,files(${FIELDS})&pageSize=500&includeItemsFromAllDrives=true&corpora=allDrives${page ? `&pageToken=${enc(page)}` : ""}`);
          inside.push(...(r.files ?? [])); page = r.nextPageToken ?? "";
        } while (page);
      } catch (e) {
        if (!(e instanceof GoogleError) || e.status !== 404) throw e;
      }
      const files = await notOurs(admin, inside.filter((f) => f.mimeType !== FOLDER));
      for (let i = 0; i < files.length; i += 200) await ask(admin, "doc_ingest", { p: files.slice(i, i + 200).map((f) => ({ ...row(f), parent: id })) });
      await ask(admin, "doc_dir_read", { p_dir: id, p_dirs: inside.filter((f) => f.mimeType === FOLDER).map((f) => ({ id: f.id, name: f.name })), p_seen: files.map((f) => f.id) });
      n += files.length;
    }));
  }
  return n;
}

// ---------------------------------------------------------------- the words inside
const TEXT = "text/plain", XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function exported(token: string, id: string, as: string): Promise<Buffer> {
  const r = await fetch(`${API}/files/${enc(id)}/export?mimeType=${enc(as)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) throw new GoogleError(`Google couldn't export the file (${r.status}).`, r.status);
  return Buffer.from(await r.arrayBuffer());
}

/** A file as it is in Drive. The index only asks for ones up to 25 MB. */
async function downloaded(token: string, id: string): Promise<Buffer> {
  const r = await fetch(`${API}/files/${enc(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) throw new GoogleError(`Google couldn't send the file (${r.status}).`, r.status);
  return Buffer.from(await r.arrayBuffer());
}

async function readTexts(admin: Admin, token: string, until: number): Promise<number> {
  let n = 0;
  while (Date.now() < until) {
    const { data } = await admin.from("doc_items").select("id, drive_id, mime, name, text_tries, doc_folders!inner(is_on)").eq("text_state", "todo").eq("doc_folders.is_on", true).is("gone_at", null).order("text_tries").limit(4);
    if (!data?.length) break;
    // Counted before reading, so a file that stops the whole run isn't tried forever.
    await Promise.all(data.map((d) => admin.from("doc_items").update({ text_tries: (d.text_tries as number) + 1, ...((d.text_tries as number) >= 3 ? { text_state: "failed" } : {}) }).eq("id", d.id as string)));
    await Promise.all(data.map(async (d) => {
      if ((d.text_tries as number) >= 3) return;
      try {
        const mime = d.mime as string, google = mime.startsWith("application/vnd.google-apps."), sheet = mime.endsWith(".spreadsheet") && google;
        const body = google ? tidyText(sheet ? sheetText(await exported(token, d.drive_id as string, XLSX)) : (await exported(token, d.drive_id as string, TEXT)).toString("utf8"))
          : await fileText(await downloaded(token, d.drive_id as string), mime, (d.name as string | null) ?? "");
        await ask(admin, "doc_put_text", { p_id: d.id, p_body: body.slice(0, 50_000) });
        n++;
      } catch (e) {
        // Too big to export, or not allowed: the file is still found by its name and labels.
        const never = e instanceof GoogleError && (e.status === 403 || e.status === 404), tries = (d.text_tries as number) + 1;
        await admin.from("doc_items").update({ text_tries: tries, text_state: never || tries >= 3 ? "failed" : "todo" }).eq("id", d.id as string);
      }
    }));
  }
  return n;
}

// ---------------------------------------------------------------- small pictures
/** Drive's own picture of a file, about `size` pixels wide. Null while Drive is still making one. */
export async function drivePicture(token: string, id: string, size: number): Promise<{ body: ArrayBuffer; type: string } | null> {
  const f = await drive<{ thumbnailLink?: string }>(token, "GET", `/files/${enc(id)}?fields=thumbnailLink`);
  if (!f.thumbnailLink) return null;
  const r = await fetch(f.thumbnailLink.replace(/=s\d+$/, `=s${size}`), { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const type = r.headers.get("content-type") ?? "";
  return r.ok && type.startsWith("image/") ? { body: await r.arrayBuffer(), type } : null;
}

/** A photo's own bytes, for one so new that Drive has no small picture of it yet. */
export async function photoBytes(token: string, id: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const r = await fetch(`${API}/files/${enc(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const type = (r.headers.get("content-type") ?? "").split(";")[0];
  return r.ok && WEB_PHOTO.test(type) && Number(r.headers.get("content-length") ?? 0) < 4_000_000 ? { body: await r.arrayBuffer(), type } : null;
}

// ---------------------------------------------------------------- copies in Drive
async function upload(token: string, meta: Record<string, unknown>, mime: string, body: Uint8Array | string, id?: string): Promise<string> {
  const mark = `docs${crypto.randomUUID()}`, head = `--${mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${mark}\r\nContent-Type: ${mime}\r\n\r\n`;
  const r = await fetch(`${UPLOAD}${id ? `/${enc(id)}` : ""}?uploadType=multipart&supportsAllDrives=true&fields=id`, {
    method: id ? "PATCH" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${mark}` },
    body: Buffer.concat([Buffer.from(head), Buffer.from(body), Buffer.from(`\r\n--${mark}--`)]), cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!r.ok || !j.id) throw new GoogleError(j.error?.message ?? `Drive error ${r.status}`, r.status);
  return j.id;
}
const trash = (token: string, id: string) => drive(token, "PATCH", `/files/${enc(id)}`, { trashed: true }).catch(() => undefined);
const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled";

interface CopyItem { id: string; code: string; title: string; summary: string | null; type: string | null; season: number | null; subteam: string | null; tags: string[]; aliases: string[]; audience: string | null; section: string | null; check_by: string | null; checked_at: string | null; changed_at: string; changed_by: string | null; deleted_at: string | null; place_id: string | null; place_drive: string | null }

async function topicNames(admin: Admin, ids: string[]): Promise<Map<string, { name: string; top: string }[]>> {
  const [{ data: links }, { data: topics }] = await Promise.all([admin.from("doc_item_topics").select("item_id, topic_id").in("item_id", ids), admin.from("doc_topics").select("id, name, parent_id")]);
  const by = new Map((topics ?? []).map((t) => [t.id as string, t as { id: string; name: string; parent_id: string | null }]));
  const out = new Map<string, { name: string; top: string }[]>();
  for (const l of links ?? []) {
    const t = by.get(l.topic_id as string), up = t?.parent_id ? by.get(t.parent_id) : null;
    if (t) out.set(l.item_id as string, [...(out.get(l.item_id as string) ?? []), { name: up ? `${up.name} > ${t.name}` : t.name, top: up?.name ?? t.name }]);
  }
  return out;
}

// ---------------------------------------------------------------- photos and videos added to pages
type Roots = { open: string; some: string };
/** Where a page's files go: the copies folder that fits who may see the page, or My Drive until a Lead picks one. */
export async function pageRoots(admin: Admin): Promise<Roots> {
  const { data: s } = await admin.from("doc_settings").select("copies_dir, private_dir").maybeSingle();
  return { open: (s?.copies_dir as string | null) ?? "root", some: (s?.private_dir as string | null) ?? "root" };
}
export const filesDir = (token: string, root: string) => findOrMakeFolder(token, root === "root" ? "Portal page photos and videos" : "Photos and videos", root);

async function moveFile(admin: Admin, token: string, f: { id: string; drive_id: string; dir: string }, root: string, dir: string, name?: string): Promise<void> {
  // Someone may have deleted it in Drive. The rest of the page still gets saved.
  await drive(token, "PATCH", `/files/${enc(f.drive_id)}?${f.dir === dir ? "" : `addParents=${enc(dir)}&removeParents=${enc(f.dir)}&`}fields=id`, name ? { name } : {}).catch((e) => { if (!(e instanceof GoogleError) || e.status !== 404) throw e; });
  await admin.from("doc_files").update({ root, dir, ...(name ? { name } : {}) }).eq("id", f.id);
}

/** A page that became private, or a new pick in Settings: its files follow. */
async function placeFiles(admin: Admin, token: string, until: number): Promise<string | undefined> {
  const r = await pageRoots(admin);
  let error: string | undefined;
  for (const f of await ask<{ id: string; drive_id: string; dir: string; root: string }[]>(admin, "doc_files_misplaced", { p_open: r.open, p_some: r.some })) {
    if (Date.now() > until) break;
    try { await moveFile(admin, token, f, f.root, await filesDir(token, f.root)); }
    catch (e) { error = `A page's photo or video couldn't be moved in Drive: ${msg(e)}`; }
  }
  return error;
}

/** Moves pictures that are still in Supabase to Drive, and clears out the small ones Media used to keep there. */
async function emptyStorage(admin: Admin, token: string, until: number): Promise<string | undefined> {
  if (s3Enabled()) return;  // Files are on the team's own storage, not in Supabase.
  const roots = await pageRoots(admin);
  while (Date.now() < until) {
    const names = await ask<string[]>(admin, "doc_old_files", { p_limit: 100 }), pages = names.filter((n) => n.startsWith("pages/")).slice(0, 10), small = names.filter((n) => n.startsWith("thumbs/"));
    if (!names.length) return;
    try {
      for (const path of pages) {
        if (Date.now() > until) return;
        const item = path.split("/")[1], { data: had } = await admin.from("doc_files").select("id").eq("old_path", path).maybeSingle();
        let id = had?.id as string | undefined;
        if (!id) {
          const { data: i } = await admin.from("doc_items").select("audience, created_by").eq("id", item).maybeSingle();
          const url = (await signedUrls(admin, DOC_BUCKET, [path], 300))[path], r = url ? await fetch(url, { cache: "no-store" }) : null;
          if (!r?.ok) throw new Error(`Supabase couldn't send ${path}.`);
          const bytes = new Uint8Array(await r.arrayBuffer()), mime = r.headers.get("content-type") ?? "image/jpeg", root = (i?.audience ?? "everyone") === "everyone" ? roots.open : roots.some, dir = await filesDir(token, root), name = path.split("/").pop()!;
          const file = await upload(token, { name, parents: [dir] }, mime, bytes);
          // The one in Supabase is only deleted once Drive has exactly the same file.
          const { md5Checksum } = await drive<{ md5Checksum?: string }>(token, "GET", `/files/${enc(file)}?fields=md5Checksum`);
          if (md5Checksum !== createHash("md5").update(bytes).digest("hex")) { await trash(token, file); throw new Error("Drive didn't get the whole file."); }
          const { data, error } = await admin.from("doc_files").insert({ item_id: item, drive_id: file, name, mime, size: bytes.length, root, dir, old_path: path, created_by: i?.created_by ?? null }).select("id").single();
          if (error) { await trash(token, file); throw new Error(error.message); }
          id = data.id as string;
        }
        await ask(admin, "doc_file_swap", { p_id: id });
        const { error } = await remove(admin, DOC_BUCKET, [path]);
        if (error) throw new Error(error.message);
      }
      if (small.length) { const { error } = await remove(admin, DOC_BUCKET, small); if (error) throw new Error(error.message); }
    } catch (e) { return `A picture couldn't be moved from Supabase to Drive: ${msg(e)}`; }
  }
}

// A link to one photo that works without signing in for ten minutes, so Google can fetch it into a new Google Doc.
const sign = (id: string, end: number) => createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`doc-photo:${id}:${end}`).digest("base64url");
export const photoLink = (kind: "file" | "media", id: string) => { const end = Date.now() + 600_000; return `${siteOrigin()}/api/documentation/${kind}/${id}?k=${end}.${sign(id, end)}`; };
export function photoKeyOk(id: string, k: string | null): boolean {
  const [end, sig = ""] = (k ?? "").split("."), want = Buffer.from(sign(id, Number(end))), got = Buffer.from(sig);
  return Number(end) > Date.now() && want.length === got.length && timingSafeEqual(want, got);
}

/** The picture bytes for each picture on a page that is still in Supabase. */
async function pagePictures(admin: Admin, body: Rich): Promise<Map<string, string>> {
  const paths = picturesIn(body).map((a) => a.path).filter((p): p is string => typeof p === "string" && p.startsWith("pages/"));
  return new Map(Object.entries(await signedUrls(admin, DOC_BUCKET, paths, 600)));
}

/** Clears away a page's old folder, but never one that someone put something else in. */
async function dropFolder(token: string, had: { dir: string; loc: string | null } | null): Promise<void> {
  if (!had?.loc) return;  // Saved before pages had their own folder, so it's a shared one.
  const inside = await drive<{ files?: unknown[] }>(token, "GET", `/files?q=${enc(`'${had.dir}' in parents and trashed = false`)}&fields=files(id)&pageSize=1&includeItemsFromAllDrives=true&corpora=allDrives`).catch(() => null);
  if (inside?.files?.length === 0) await trash(token, had.dir);
}

/** The folder someone picked for this page, if it's still there and private enough. */
async function pickedPlace(token: string, it: CopyItem, root: string): Promise<string | null> {
  if (!it.place_id || !(await folderAlive(token, it.place_id))) return null;
  if ((it.audience ?? "everyone") === "everyone") return it.place_id;
  // Not everyone may see the page, so only a folder in the private copies' own drive will do.
  const { driveId } = await drive<{ driveId?: string }>(token, "GET", `/files/${enc(root)}?fields=driveId`);
  return driveId && driveId === it.place_drive ? it.place_id : null;
}

async function saveCopy(admin: Admin, token: string, it: CopyItem, roots: { everyone: string; some: string | null }): Promise<void> {
  const { data: had } = await admin.from("doc_copies").select("*").eq("item_id", it.id).maybeSingle();
  const root = (it.audience ?? "everyone") === "everyone" ? roots.everyone : roots.some;
  if (!root) {
    // Not everyone may see it and there's no private place for its copy, so it gets none.
    if (had) { await trash(token, had.file_id as string); for (const p of Object.values(had.pics as Record<string, string>)) await trash(token, p); await dropFolder(token, had as { dir: string; loc: string | null }); await admin.from("doc_copies").delete().eq("item_id", it.id); }
    return;
  }
  const topics = (await topicNames(admin, [it.id])).get(it.id) ?? [];
  const loc = it.deleted_at ? await findOrMakeFolder(token, "Deleted", root)
    : await pickedPlace(token, it, root) ?? await findOrMakeFolder(token, it.season ? String(it.season) : "Every season", await findOrMakeFolder(token, it.type === "notebook" ? "Engineering notebook" : fileName(topics[0]?.top ?? "No topic"), root));
  // A page that became private (or public) starts over in the other place, so nothing stays behind in the old one.
  const same = had && had.root === root && (await folderAlive(token, had.file_id as string));
  // The page's own folder. It moves as a whole when it can, so anything else people put in it comes along.
  const own = `${fileName(it.title)} (${it.code})`;
  let dir = "";
  if (same && had.loc && (await folderAlive(token, had.dir as string))) {
    try { await drive(token, "PATCH", `/files/${enc(had.dir as string)}?${had.loc === loc ? "" : `addParents=${enc(loc)}&removeParents=${enc(had.loc as string)}&`}fields=id`, { name: own }); dir = had.dir as string; }
    catch (e) { if (had.loc === loc || !(e instanceof GoogleError) || e.status >= 500 || e.status === 429) throw e; /* Google won't move a folder to another drive, so its files move one by one. */ }
  }
  dir ||= await findOrMakeFolder(token, own, loc);
  const move = async (id: string) => { if (had && had.dir !== dir) await drive(token, "PATCH", `/files/${enc(id)}?addParents=${enc(dir)}&removeParents=${enc(had.dir as string)}&fields=id`, {}); };
  const old = (same ? had.pics : {}) as Record<string, string>;
  if (had && !same) { await trash(token, had.file_id as string); for (const p of Object.values(had.pics as Record<string, string>)) await trash(token, p); }
  const { data: v } = await admin.from("doc_versions").select("body, n, saved_at").eq("item_id", it.id).order("n", { ascending: false }).limit(1).maybeSingle();
  const body = (v?.body ?? { type: "doc", content: [] }) as Rich, urls = await pagePictures(admin, body), pics: Record<string, string> = {}, names = new Map<string, string>();
  for (const [path, url] of urls) {
    const name = `${it.code}-${path.split("/").pop()!.slice(0, 8)}.${path.split(".").pop()}`;
    names.set(path, name);
    if (old[path]) { pics[path] = old[path]; await move(old[path]); continue; }
    const r = await fetch(url, { cache: "no-store" });
    if (r.ok) pics[path] = await upload(token, { name, parents: [dir] }, r.headers.get("content-type") ?? "image/jpeg", new Uint8Array(await r.arrayBuffer()));
  }
  for (const [path, id] of Object.entries(old)) if (!pics[path]) await trash(token, id);
  // Photos and videos added to the page sit beside its Markdown file.
  const added = picturesIn(body).map((a) => a.file).filter((f): f is string => typeof f === "string");
  const { data: files } = added.length ? await admin.from("doc_files").select("id, drive_id, dir, name, mime").eq("item_id", it.id).in("id", added) : { data: [] };
  for (const f of files ?? []) {
    const name = String(f.name).startsWith(`${it.code}-`) ? (f.name as string) : `${it.code}-${String(f.id).slice(0, 4)}-${fileName(f.name as string).replace(/[^\w.-]+/g, "-").slice(-60)}`;
    names.set(f.id as string, name);
    if (f.dir !== dir || f.name !== name) await moveFile(admin, token, f as { id: string; drive_id: string; dir: string }, root, dir, name);
  }
  const picked = picturesIn(body).map((a) => a.media).filter((m): m is string => typeof m === "string");
  const { data: media } = picked.length ? await admin.from("doc_items").select("id, url").in("id", picked) : { data: [] };
  const link = `${siteOrigin()}${docHref(it.code)}`;
  const md = frontMatter({ title: it.title, summary: it.summary, type: label(TYPES, it.type), season: it.season === 0 ? "Every season" : it.season, subteam: it.subteam, topics: topics.map((t) => t.name), tags: it.tags, also_called: it.aliases,
      event_section: label(SECTIONS, it.section), changed: it.changed_at.slice(0, 10), changed_by: it.changed_by, checked: it.checked_at?.slice(0, 10), check_by: it.check_by, link })
    + `<!-- This is a copy of a portal page. Changes made here don't go back to the portal. Edit the page at ${link} -->\n\n# ${it.title.replace(/([\\`*_[\]<>])/g, "\\$1")}\n\n${it.summary ? `*${it.summary.replace(/([\\`*_[\]<>])/g, "\\$1")}*\n\n` : ""}`
    + toMarkdown(body, (a) => (typeof (a.file ?? a.path) === "string" ? names.get((a.file ?? a.path) as string) ?? null : ((media ?? []).find((m) => m.id === a.media)?.url as string | undefined) ?? null));
  const name = `${fileName(it.title)} (${it.code}).md`;
  if (same) await move(had.file_id as string);
  const file = await upload(token, same ? { name } : { name, parents: [dir] }, "text/markdown; charset=UTF-8", md, same ? (had.file_id as string) : undefined);
  await admin.from("doc_copies").upsert({ item_id: it.id, file_id: file, root, dir, loc, pics, saved_at: new Date().toISOString(), deleted: !!it.deleted_at });
  if (had && had.dir !== dir) await dropFolder(token, had as { dir: string; loc: string | null });
}

interface Settings { copies_on: boolean; copies_dir: string | null; private_dir: string | null; csv_at: string | null }

async function saveCopies(admin: Admin, token: string, s: Settings, until: number): Promise<{ saved: number; error?: string }> {
  if (!s.copies_on || !s.copies_dir) return { saved: 0 };
  let saved = 0, error: string | undefined;
  const failed: string[] = [];
  while (Date.now() < until) {
    let q = admin.from("doc_items").select("id, code, title, summary, type, season, subteam, tags, aliases, audience, section, check_by, checked_at, changed_at, changed_by, deleted_at, place_id, place_drive").eq("copy_todo", true).eq("kind", "page").order("changed_at").limit(1);
    if (failed.length) q = q.not("id", "in", `(${failed.join(",")})`);
    const it = (await q.maybeSingle()).data as CopyItem | null;
    if (!it) break;
    // Cleared first, so a save made while this runs marks it again.
    await admin.from("doc_items").update({ copy_todo: false }).eq("id", it.id);
    try { await saveCopy(admin, token, it, { everyone: s.copies_dir, some: s.private_dir }); saved++; }
    catch (e) { error = `The copy of "${it.title}" couldn't be saved: ${msg(e)}`; failed.push(it.id); await admin.from("doc_items").update({ copy_todo: true }).eq("id", it.id); if (failed.length >= 3) break; }
  }
  return { saved, error };
}

const csvCell = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : /^[=+@-]/.test(s) ? `'${s}` : s; };

/** Once a week, a list of every doc with its labels. Ones not everyone may see go in the private copies folder's list. */
async function saveIndex(admin: Admin, token: string, s: Settings): Promise<void> {
  if (!s.copies_on || !s.copies_dir || (s.csv_at && Date.now() - Date.parse(s.csv_at) < 7 * 86_400_000)) return;
  type R = { id: string; code: string; kind: string; title: string; type: string | null; season: number | null; subteam: string | null; tags: string[]; url: string | null; audience: string | null; changed_at: string; doc_folders: { audience: string; is_on: boolean } | null };
  const all: R[] = [];
  for (let i = 0; ; i += 1000) {
    const { data } = await admin.from("doc_items").select("id, code, kind, title, type, season, subteam, tags, url, audience, changed_at, doc_folders(audience, is_on)").neq("kind", "media").is("deleted_at", null).is("gone_at", null).eq("hidden", false).order("title").order("id").range(i, i + 999);
    all.push(...((data ?? []) as unknown as R[]));
    if ((data?.length ?? 0) < 1000) break;
  }
  const shown = all.filter((r) => !r.doc_folders || r.doc_folders.is_on), topics = new Map<string, { name: string }[]>();
  for (let i = 0; i < shown.length; i += 200) for (const [k, v] of await topicNames(admin, shown.slice(i, i + 200).map((r) => r.id))) topics.set(k, v);
  for (const [dir, open] of [[s.copies_dir, true], [s.private_dir, false]] as const) {
    if (!dir) continue;
    const rows = shown.filter((r) => ((r.audience ?? "everyone") === "everyone" && (r.doc_folders?.audience ?? "everyone") === "everyone") === open);
    const csv = [["Title", "Kind", "Topics", "Type", "Season", "Sub-team", "Tags", "Changed", "Portal link", "File or web link"], ...rows.map((r) => [r.title, r.kind === "drive" ? "Drive file" : r.kind === "page" ? "Portal page" : "Web link",
      (topics.get(r.id) ?? []).map((t) => t.name).join("; "), label(TYPES, r.type), seasonLabel(r.season), r.subteam, r.tags.join("; "), r.changed_at.slice(0, 10), `${siteOrigin()}${docHref(r.code)}`, r.url])].map((l) => l.map(csvCell).join(",")).join("\n");
    const name = "Documentation index.csv", q = `name = '${name}' and '${dir}' in parents and trashed = false`;
    const hit = (await drive<{ files?: { id: string }[] }>(token, "GET", `/files?q=${enc(q)}&fields=files(id)&pageSize=1&includeItemsFromAllDrives=true&corpora=allDrives`)).files?.[0]?.id;
    await upload(token, hit ? { name } : { name, parents: [dir] }, "text/csv; charset=UTF-8", `\uFEFF${csv}`, hit);
  }
  await admin.from("doc_settings").update({ csv_at: new Date().toISOString() }).eq("id", true);
}

// ---------------------------------------------------------------- access given on open
/** Take back access the app gave to people who may no longer see the doc. */
async function takeBack(admin: Admin, token: string): Promise<void> {
  for (const s of await ask<{ item_id: string; user_id: string; drive_id: string; perm_id: string }[]>(admin, "doc_stale_shares")) {
    try { await drive(token, "DELETE", `/files/${enc(s.drive_id)}/permissions/${enc(s.perm_id)}`); }
    catch (e) { if (!(e instanceof GoogleError) || e.status !== 404) continue; }
    await admin.from("doc_shares").delete().eq("item_id", s.item_id).eq("user_id", s.user_id).eq("drive_id", s.drive_id);
  }
}

// ---------------------------------------------------------------- all of it, until the time runs out
export interface SyncResult { skipped?: string; changed?: number; read?: number; texts?: number; copies?: number; error?: string }

export async function syncDocs(ms: number): Promise<SyncResult> {
  const admin = createAdminClient();
  const { data: s } = await admin.from("doc_settings").select("copies_on, copies_dir, private_dir, csv_at").maybeSingle();
  if (!s) return { skipped: "not set up" };
  if (!(await driveRow())?.refresh_token_enc) return { skipped: "Google Drive isn't connected" };
  const { count } = await admin.from("doc_folders").select("id", { count: "exact", head: true });
  if (!count && !s.copies_on) return { skipped: "no folders yet" };
  if (!(await ask<boolean>(admin, "doc_lock", { p_seconds: Math.ceil(ms / 1000) + 30 }))) return { skipped: "already running" };
  const out: SyncResult = {}, until = Date.now() + ms;
  try {
    const token = await driveToken();
    out.changed = await readChanges(admin, token, until);
    out.read = await readFolders(admin, token, until);
    const moved = [await emptyStorage(admin, token, Math.min(until, Date.now() + ms / 4)), await placeFiles(admin, token, until)].find(Boolean);
    const c = await saveCopies(admin, token, s as Settings, Math.min(until, Date.now() + ms / 3));
    out.copies = c.saved;
    out.texts = await readTexts(admin, token, Math.min(until, Date.now() + ms / 2));
    await takeBack(admin, token);
    if (Date.now() < until) await saveIndex(admin, token, s as Settings);
    out.error = moved ?? c.error;
  } catch (e) {
    out.error = msg(e);
  }
  await admin.from("doc_settings").update({ synced_at: new Date().toISOString(), sync_error: out.error?.slice(0, 300) ?? null }).eq("id", true);
  await ask(admin, "doc_lock", { p_seconds: 0 }).catch(() => undefined);
  return out;
}

/** The background job's turn: short, because other apps' jobs share the same minute. `left` is what they left of it. */
export const runDocJobs = async (left: number): Promise<SyncResult> => (left < 4_000 ? { skipped: "no time left" } : syncDocs(Math.min(12_000, left)));

// ---------------------------------------------------------------- single files
export { FIELDS as DOC_FILE_FIELDS };

/** Add one file now instead of waiting for the next check, for an upload that just finished. False when it isn't in a chosen folder. */
export async function indexFile(id: string): Promise<string | null> {
  const token = await driveToken(), admin = createAdminClient();
  const f = await drive<GFile>(token, "GET", `/files/${enc(id)}?fields=${FIELDS}`);
  if (f.trashed || !(await ask<number>(admin, "doc_ingest", { p: [row(f)] }))) return null;
  return ((await admin.from("doc_items").select("id").eq("drive_id", id).maybeSingle()).data?.id as string | undefined) ?? null;
}

/** Make a Google Doc from a page, in the copies folder, that `email` can edit. */
export async function pageToGoogleDoc(title: string, html: string, open: boolean, email: string): Promise<string> {
  const { data: s } = await createAdminClient().from("doc_settings").select("copies_dir, private_dir").maybeSingle();
  const root = (open ? s?.copies_dir : s?.private_dir) as string | null | undefined;
  if (!root) throw new Error(open ? "A Lead has to pick where copies go first (Documentation, Admin, Settings)." : "Not everyone may see this page, and a Lead hasn't picked a private place for copies yet (Documentation, Admin, Settings).");
  const token = await driveToken(), dir = await findOrMakeFolder(token, "Google Docs made from pages", root);
  const id = await upload(token, { name: fileName(title), parents: [dir], mimeType: "application/vnd.google-apps.document" }, "text/html; charset=UTF-8", `<html><body>${html}</body></html>`);
  // If sharing fails they may still have access through the Shared drive, so the file is kept.
  await drive(token, "POST", `/files/${enc(id)}/permissions?sendNotificationEmail=false&fields=id`, { type: "user", role: "writer", emailAddress: email }).catch(() => undefined);
  return `https://docs.google.com/document/d/${id}/edit`;
}

/** Let one person read one file. Returns the permission's id. */
export async function shareFile(id: string, email: string): Promise<string> {
  const token = await driveToken();
  return (await drive<{ id: string }>(token, "POST", `/files/${enc(id)}/permissions?sendNotificationEmail=false&fields=id`, { type: "user", role: "reader", emailAddress: email })).id;
}
