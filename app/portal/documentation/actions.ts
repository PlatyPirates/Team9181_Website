"use server";
// The few things in Documentation that need the team's Google account or a permission change. Everything else goes
// from the browser straight to Supabase (0084_documentation.sql).
import { headers } from "next/headers";
import { requireMember } from "@/lib/auth";
import { GoogleError } from "@/lib/calendar/google";
import { DOC_BUCKET, DOC_PERMS, docHref, isUuid, type DocFull, type DocPerm, type Rich } from "@/lib/docs";
import { WEB_PHOTO, filesDir, indexFile, pageRoots, pageToGoogleDoc, photoLink, shareFile } from "@/lib/docs-drive";
import { picturesIn, toHtml } from "@/lib/docs-markdown";
import { drive, driveRow, driveToken, findOrMakeFolder, startUpload } from "@/lib/events-drive";
import { EVT_ROLE_KEYS as ROLE_KEYS, frcSeason } from "@/lib/events";
import { signedUrls } from "@/lib/files";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";

export type ActionState = { error?: string; ok?: boolean };
const YMD = /^\d{4}-\d{2}-\d{2}$/, DRIVE_ID = /^[\w-]{4,100}$/;
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Something went wrong.").replace(/^.*?ERROR:\s*/, "") });

async function need(want: DocPerm) {
  const me = await requireMember("/portal/documentation");
  const sb = await createClient();
  const { data } = await sb.rpc("doc_can", { want });
  if (data !== true) throw new Error("You don't have permission to do that.");
  return { me, sb, admin: createAdminClient() };
}

const googleEmail = async (admin: ReturnType<typeof createAdminClient>, id: string, fallback: string | null | undefined): Promise<string | null> => {
  const { data } = await admin.from("google_calendar_links").select("google_email").eq("user_id", id).maybeSingle();
  return ((data?.google_email as string | null | undefined) || fallback || "").trim().toLowerCase() || null;
};

/** "Can't open it?": let this person read one Drive file they may see here: a doc, or a video on a page (`fileId`). The app takes it back if they stop being allowed to. */
export async function getAccess(itemId: string | null, fileId?: string): Promise<ActionState & { email?: string }> {
  try {
    const { me, sb, admin } = await need("open_app");
    if (fileId) {
      const { data } = isUuid(fileId) ? await sb.rpc("doc_drive_of", { p_file: fileId }) : { data: null };
      itemId = (data as { item: string } | null)?.item ?? null;
    }
    if (!isUuid(itemId)) return { error: "That isn't here any more." };
    if ((await sb.rpc("doc_sees", { p_id: itemId })).data !== true) return { error: fileId ? "Save the page first." : "That doc isn't here any more." };
    const [{ data: i }, email, row] = await Promise.all([fileId ? admin.from("doc_files").select("drive_id").eq("id", fileId).maybeSingle() : admin.from("doc_items").select("drive_id").eq("id", itemId).maybeSingle(), googleEmail(admin, me.id, me.email), driveRow()]);
    if (!i?.drive_id) return { error: "That isn't a Google Drive file." };
    if (!email) return { error: "Add an email address to your profile first." };
    if (email === row?.google_email?.toLowerCase()) return { ok: true, email };
    const { data: had } = await admin.from("doc_shares").select("email").eq("item_id", itemId).eq("user_id", me.id).eq("drive_id", i.drive_id).maybeSingle();
    if (had?.email === email) return { ok: true, email };
    const perm = await shareFile(i.drive_id as string, email);
    const { error } = await admin.from("doc_shares").upsert({ item_id: itemId, user_id: me.id, drive_id: i.drive_id, email, perm_id: perm });
    return error ? { error: error.message } : { ok: true, email };
  } catch (e) {
    if (e instanceof GoogleError && /google account|invalid|notif/i.test(e.message)) return { error: "Google doesn't know that email address. Use one with a Google account in your profile." };
    return err(e);
  }
}

/** "Save as a Google Doc" on a portal page. */
export async function makeGoogleDoc(code: string): Promise<ActionState & { url?: string }> {
  try {
    const { me, sb, admin } = await need("write");
    const { data } = await sb.rpc("doc_get", { p_code: String(code) });
    const d = data as DocFull | null;
    if (!d || d.kind !== "page") return { error: "That page isn't here any more." };
    const email = await googleEmail(admin, me.id, me.email);
    if (!email) return { error: "Add an email address to your profile first." };
    const body = d.body ?? ({ type: "doc" } as Rich);
    const urls = await signedUrls(sb, DOC_BUCKET, picturesIn(body).map((a) => a.path).filter((p): p is string => typeof p === "string"), 600);
    // Google fetches the photos itself. A video becomes a link to this page.
    const page = `${process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org"}${docHref(d.code)}`;
    const html = `<h1>${d.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</h1>${toHtml(body, (a) => (isUuid(a.file) ? (a.video ? page : photoLink("file", a.file)) : isUuid(a.media) ? (a.video ? page : photoLink("media", a.media)) : typeof a.path === "string" ? urls[a.path] ?? null : null))}`;
    return { ok: true, url: await pageToGoogleDoc(d.title, html, (d.audience ?? "everyone") === "everyone", email) };
  } catch (e) { return err(e); }
}

// ---------------------------------------------------------------- photos and video with no event
const MAX_UPLOAD = 5 * 1024 ** 3;
const origin = async () => { const h = await headers(); return h.get("origin") ?? `https://${h.get("x-forwarded-host") ?? h.get("host")}`; };

/** The chosen photo folder that everyone sees, or null. Uploads go to its "2027 Season / Added from the portal". */
async function mediaRoot(admin: ReturnType<typeof createAdminClient>): Promise<string | null> {
  const { data } = await admin.from("doc_folders").select("drive_id").eq("feeds", "media").eq("is_on", true).eq("audience", "everyone").order("added_at").limit(1).maybeSingle();
  return (data?.drive_id as string | undefined) ?? null;
}

export async function startMedia(name: string, mime: string, size: number): Promise<ActionState & { url?: string }> {
  try {
    const { admin } = await need("write");
    if (!/^(image|video)\//.test(mime)) return { error: "Only photos and videos can go here." };
    if (!(size > 0) || size > MAX_UPLOAD) return { error: "That file is too big (5 GB at most)." };
    const root = await mediaRoot(admin);
    if (!root) return { error: "A Lead has to turn on a photo folder first (Admin, Folders)." };
    const token = await driveToken(), names = [`${frcSeason(new Date().toISOString())} Season`, "Added from the portal"];
    let dir = root;
    for (const n of names) {
      const parent = dir;
      dir = await findOrMakeFolder(token, n, parent);
      await admin.from("doc_dirs").upsert({ id: dir, parent, name: n, crawled_at: new Date().toISOString() }, { onConflict: "id", ignoreDuplicates: true });
    }
    return { ok: true, url: await startUpload(dir, name, mime, size, await origin()) };
  } catch (e) { return err(e); }
}

// ---------------------------------------------------------------- photos and videos added to a page
/** The Drive folder a page's files go in. `open`: everyone may see the page. */
async function pageDir(admin: ReturnType<typeof createAdminClient>, pageId: string, open: boolean) {
  const [{ data: i }, roots] = await Promise.all([admin.from("doc_items").select("audience").eq("id", pageId).maybeSingle(), pageRoots(admin)]);
  const root = open && (i?.audience ?? "everyone") === "everyone" ? roots.open : roots.some;
  return { root, dir: await filesDir(await driveToken(), root) };
}

/** The browser sends the file straight to Google, so it never passes through the website or Supabase. */
export async function startPageFile(pageId: string, name: string, mime: string, size: number, open: boolean): Promise<ActionState & { url?: string }> {
  try {
    const { sb, admin } = await need("write");
    if (!isUuid(pageId) || (await sb.rpc("doc_page_writes", { p_id: pageId })).data !== true) return { error: "You can't add files to this page." };
    if (!WEB_PHOTO.test(mime) && !mime.startsWith("video/")) return { error: "Only photos and videos can go in a page." };
    if (!(size > 0) || size > MAX_UPLOAD) return { error: "That file is too big (5 GB at most)." };
    return { ok: true, url: await startUpload((await pageDir(admin, pageId, open)).dir, name, mime, size, await origin()) };
  } catch (e) { return err(e); }
}

/** Only a file that was just put in the page folder and that no page has yet, so this can't be used to look at other files. */
export async function finishPageFile(pageId: string, driveId: string, open: boolean): Promise<ActionState & { id?: string }> {
  try {
    const { me, sb, admin } = await need("write");
    if (!DRIVE_ID.test(driveId) || !isUuid(pageId) || (await sb.rpc("doc_page_writes", { p_id: pageId })).data !== true) return { error: "You can't add files to this page." };
    const [{ root, dir }, f] = await Promise.all([pageDir(admin, pageId, open), drive<{ name: string; mimeType: string; size?: string; parents?: string[]; createdTime?: string; trashed?: boolean }>(await driveToken(), "GET", `/files/${driveId}?fields=name,mimeType,size,parents,createdTime,trashed`)]);
    if (f.trashed || !f.parents?.includes(dir) || Date.parse(f.createdTime ?? "") < Date.now() - 86_400_000 || (!WEB_PHOTO.test(f.mimeType) && !f.mimeType.startsWith("video/"))) return { error: "That upload can't be used. Try adding it again." };
    const { data, error } = await admin.from("doc_files").insert({ item_id: pageId, drive_id: driveId, name: f.name.slice(0, 300), mime: f.mimeType, size: Number(f.size) || null, root, dir, created_by: me.id }).select("id").single();
    return error ? { error: "That upload can't be used. Try adding it again." } : { ok: true, id: data.id as string };
  } catch (e) { return err(e); }
}

/** Put a finished upload in the index now. It has to be in a chosen folder, so this can't be used to look at other files. */
export async function finishMedia(fileId: string): Promise<ActionState & { id?: string }> {
  try {
    const { me, admin } = await need("write");
    if (!DRIVE_ID.test(fileId)) return { error: "Unknown file." };
    const id = await indexFile(fileId);
    if (!id) return { ok: true };
    await admin.from("doc_items").update({ created_by: me.id, changed_by: me.full_name || me.username }).eq("id", id).is("created_by", null)
      .like("path", "%Added from the portal").gt("created_at", new Date(Date.now() - 3_600_000).toISOString());  // only an upload that just happened becomes theirs
    return { ok: true, id };
  } catch (e) { return err(e); }
}

// ---------------------------------------------------------------- where one page goes
/** Pick the Drive folder a page's own folder goes in, or null to let the portal sort it. */
export async function setPagePlace(pageId: string, folder: { id: string; path: string } | null): Promise<ActionState> {
  try {
    const { sb, admin } = await need("place");
    if (!isUuid(pageId) || (await sb.rpc("doc_edits", { p_id: pageId })).data !== true) return { error: "You can't edit this page." };
    let to: { place_id: string | null; place_path: string | null; place_drive: string | null } = { place_id: null, place_path: null, place_drive: null };
    if (folder) {
      if (!DRIVE_ID.test(folder.id) || (await sb.rpc("doc_place_ok", { p_folder: folder.id })).data !== true) return { error: "You can't use that folder." };
      const f = await drive<{ id: string; driveId?: string; mimeType?: string; trashed?: boolean }>(await driveToken(), "GET", `/files/${folder.id}?fields=id,driveId,mimeType,trashed`);
      if (f.trashed || f.mimeType !== "application/vnd.google-apps.folder") return { error: "That folder isn't there any more. Pick another one." };
      to = { place_id: f.id, place_path: String(folder.path).slice(0, 400), place_drive: f.driveId ?? null };
    }
    const { error } = await admin.from("doc_items").update({ ...to, copy_todo: true }).eq("id", pageId).eq("kind", "page");
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}

// ---------------------------------------------------------------- where copies go
/** Make (or find) the "Portal copies" folder inside the picked one. `which` = pages everyone may see, or the rest. */
export async function setCopiesFolder(which: "everyone" | "some", parentId: string, path: string): Promise<ActionState> {
  try {
    const { admin } = await need("folders");
    if (!DRIVE_ID.test(parentId)) return { error: "Unknown folder." };
    const dir = await findOrMakeFolder(await driveToken(), "Portal copies", parentId), where = `${path.slice(0, 400)} / Portal copies`;
    const { data: clash } = await admin.from("doc_folders").select("name").eq("drive_id", dir).maybeSingle();
    if (clash) return { error: "That folder is on the Folders list. Take it off there first." };
    const { data: s } = await admin.from("doc_settings").select("copies_dir, private_dir").eq("id", true).maybeSingle();
    if (dir === (which === "everyone" ? s?.private_dir : s?.copies_dir)) return { error: "Pick a different place: these two have to be apart, or private pages would sit beside the others." };
    const { error } = await admin.from("doc_settings").update(which === "everyone" ? { copies_dir: dir, copies_path: where, copies_on: true, csv_at: null } : { private_dir: dir, private_path: where, csv_at: null }).eq("id", true);
    if (error) return { error: error.message };
    // The copies must never show up in search.
    await admin.from("doc_dirs").delete().eq("id", dir);
    await admin.rpc("doc_relocate");
    await admin.from("doc_items").update({ copy_todo: true }).eq("kind", "page").is("deleted_at", null);
    return { ok: true };
  } catch (e) { return err(e); }
}

// ---------------------------------------------------------------- permissions
const isPerm = (p: string) => (DOC_PERMS as readonly string[]).includes(p);

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("manage_permissions");
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("doc_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("doc_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_permissions");
    if (!isPerm(perm) || !isUuid(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("doc_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("doc_perm_overrides").upsert({ user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(), expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null });
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}
