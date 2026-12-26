import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { encrypt, decrypt } from "@/lib/calendar/crypto";
import { GoogleError, googleConfig, googleReady, refreshAccessToken } from "@/lib/calendar/google";
import { folderSegments, type DocStage } from "@/lib/events";

// Team Events photos and videos live in the team's Google Drive (the Team 9181
// Shared drive), not Supabase. A Lead connects the team Google account once
// (Team Events → Settings). Full Drive scope, so uploads can go into the team's
// existing folders (SirFelix 2026-12-17); the account must be a member of the
// Shared drive. Every call passes supportsAllDrives.
// Uploads go from the browser straight to Google through a resumable upload
// session the server opens, so big videos never pass through Vercel.

export const DRIVE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/drive"];
const DRIVE_SCOPE = DRIVE_SCOPES[2]!;
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";

export const driveReady = googleReady;

export function driveAuthUrl(state: string, redirectUri: string): string {
  const q = new URLSearchParams({
    client_id: googleConfig().clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** Code → tokens. Checks the Drive scope was granted. */
export async function exchangeDriveCode(code: string, redirectUri: string) {
  const { clientId, clientSecret } = googleConfig();
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: "authorization_code" }),
    cache: "no-store",
  });
  const t = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string; error_description?: string };
  if (!r.ok || t.error || !t.access_token) throw new GoogleError(t.error_description || t.error || `Google token error ${r.status}`, r.status, t.error);
  let email: string | null = null;
  try {
    if (t.id_token) email = JSON.parse(Buffer.from(t.id_token.split(".")[1]!, "base64url").toString("utf8")).email ?? null;
  } catch { email = null; }
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? null,
    expiresIn: t.expires_in ?? 3600,
    email,
    hasDrive: (t.scope ?? "").split(" ").includes(DRIVE_SCOPE),
  };
}

export interface DriveRow {
  google_email: string | null; refresh_token_enc: string | null; access_token_enc: string | null; access_expires_at: string | null;
  base_folder_id: string | null; base_folder_path: string | null; folder_pattern: string | null; connected_at: string | null; last_error: string | null;
}

export async function driveRow(): Promise<DriveRow | null> {
  const { data } = await createAdminClient().from("evt_drive").select("*").maybeSingle();
  return (data as DriveRow | null) ?? null;
}

export async function driveStatus(): Promise<{ ready: boolean; connected: boolean; email: string | null; error: string | null }> {
  const row = await driveRow();
  return { ready: driveReady(), connected: !!row?.refresh_token_enc, email: row?.google_email ?? null, error: row?.last_error ?? null };
}

/** A fresh access token for the team Drive (cached in evt_drive until a minute before it expires). */
export async function driveToken(): Promise<string> {
  const row = await driveRow();
  if (!row?.refresh_token_enc) throw new Error("Google Drive isn't connected yet. A Lead connects it in Team Events → Settings.");
  if (row.access_token_enc && row.access_expires_at && Date.parse(row.access_expires_at) > Date.now() + 60_000) {
    const t = decrypt(row.access_token_enc);
    if (t) return t;
  }
  const refresh = decrypt(row.refresh_token_enc);
  if (!refresh) throw new Error("The saved Google sign-in can't be read. Reconnect Google Drive in Team Events → Settings.");
  const admin = createAdminClient();
  try {
    const token = await refreshAccessToken(refresh);
    await admin.from("evt_drive").update({
      access_token_enc: encrypt(token), access_expires_at: new Date(Date.now() + 50 * 60_000).toISOString(), last_error: null,
    }).eq("id", true);
    return token;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from("evt_drive").update({ last_error: msg.slice(0, 300) }).eq("id", true);
    throw new Error(e instanceof GoogleError && e.needsReconnect ? "Google Drive needs to be reconnected (Team Events → Settings)." : `Google Drive: ${msg}`);
  }
}

export async function drive<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const url = `${API}${path}${path.includes("?") ? "&" : "?"}supportsAllDrives=true`;
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new GoogleError(j.error?.message || `Drive error ${r.status}`, r.status);
  }
  return (r.status === 204 ? {} : await r.json()) as T;
}

export async function folderAlive(token: string, id: string | null | undefined): Promise<boolean> {
  if (!id) return false;
  try {
    const f = await drive<{ trashed?: boolean }>(token, "GET", `/files/${encodeURIComponent(id)}?fields=id,trashed`);
    return !f.trashed;
  } catch {
    return false;
  }
}

async function makeFolder(token: string, name: string, parent?: string): Promise<string> {
  const f = await drive<{ id: string }>(token, "POST", "/files?fields=id", { name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) });
  return f.id;
}

const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export async function findOrMakeFolder(token: string, name: string, parent: string): Promise<string> {
  const query = `name = '${q(name)}' and '${q(parent)}' in parents and mimeType = '${FOLDER}' and trashed = false`;
  const r = await drive<{ files: { id: string }[] }>(token, "GET",
    `/files?q=${encodeURIComponent(query)}&fields=files(id)&pageSize=1&includeItemsFromAllDrives=true&corpora=allDrives`);
  if (r.files?.[0]) return r.files[0].id;
  return makeFolder(token, name, parent);
}

export interface FolderInfo { id: string; name: string }

/** Subfolders of a folder (or of a Shared drive root), for the folder picker. "root" = My Drive. */
export async function listFolders(parent: string): Promise<FolderInfo[]> {
  const token = await driveToken();
  const out: FolderInfo[] = [];
  let page = "";
  for (let i = 0; i < 5; i++) {
    const query = `'${q(parent)}' in parents and mimeType = '${FOLDER}' and trashed = false`;
    const r = await drive<{ files: FolderInfo[]; nextPageToken?: string }>(token, "GET",
      `/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(id,name)&orderBy=name&pageSize=200&includeItemsFromAllDrives=true&corpora=allDrives${page ? `&pageToken=${page}` : ""}`);
    out.push(...(r.files ?? []));
    if (!r.nextPageToken) break;
    page = r.nextPageToken;
  }
  return out;
}

/** Shared drives the team account belongs to, plus My Drive. */
export async function listDrives(): Promise<FolderInfo[]> {
  const token = await driveToken();
  const r = await fetch(`${API}/drives?pageSize=100&fields=drives(id,name)`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as { drives?: FolderInfo[]; error?: { message?: string } };
  if (!r.ok) throw new GoogleError(j.error?.message || `Drive error ${r.status}`, r.status);
  return [...(j.drives ?? []), { id: "root", name: "My Drive" }];
}

export async function folderName(id: string): Promise<string | null> {
  try {
    const token = await driveToken();
    const f = await drive<{ name: string; trashed?: boolean }>(token, "GET", `/files/${encodeURIComponent(id)}?fields=name,trashed`);
    return f.trashed ? null : f.name;
  } catch {
    return null;
  }
}

/**
 * The event's upload folder. An organizer's pick is used as is. Otherwise it is
 * found (or made) under the type's base folder, or the team default, following
 * the pattern, e.g. 06 Photos & Video → 2027 Season → Mock Kick-Off.
 */
export async function eventFolder(ev: { id: string; title: string; starts_at: string; type_key: string; drive_folder_id: string | null; drive_folder_picked?: boolean }): Promise<string> {
  const token = await driveToken();
  if (await folderAlive(token, ev.drive_folder_id)) return ev.drive_folder_id!;
  const admin = createAdminClient();
  if (ev.drive_folder_picked) {
    await admin.from("evt_events").update({ drive_folder_id: null, drive_folder_path: null, drive_folder_picked: false }).eq("id", ev.id);
  }
  const [row, { data: type }] = await Promise.all([
    driveRow(),
    admin.from("evt_types").select("drive_folder_id, drive_folder_path, folder_pattern").eq("key", ev.type_key).maybeSingle(),
  ]);
  const typeBase = type?.drive_folder_id && (await folderAlive(token, type.drive_folder_id as string)) ? (type.drive_folder_id as string) : null;
  const base = typeBase ?? row?.base_folder_id ?? null;
  const basePath = (typeBase ? (type?.drive_folder_path as string | null) : row?.base_folder_path) ?? "";
  if (!base) throw new Error("A Lead needs to pick where uploads go first (Team Events → Settings → Google Drive).");
  const pattern = ((typeBase ? (type?.folder_pattern as string | null) : null) ?? row?.folder_pattern ?? "{season} Season/{title}").trim();
  let folder = base;
  const segs = folderSegments(pattern, ev);
  for (const name of segs) folder = await findOrMakeFolder(token, name, folder);
  const path = [basePath, ...segs].filter(Boolean).join(" / ");
  await admin.from("evt_events").update({ drive_folder_id: folder, drive_folder_path: path }).eq("id", ev.id);
  return folder;
}

/**
 * Opens a resumable upload into the folder and returns the session URL. The
 * browser PUTs the file there directly. The Origin header lets that browser
 * request pass Google's CORS check.
 */
export async function startUpload(folderId: string, name: string, mime: string, size: number, origin: string): Promise<string> {
  const token = await driveToken();
  const r = await fetch(`${UPLOAD}?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": mime,
      "X-Upload-Content-Length": String(size),
      Origin: origin,
    },
    body: JSON.stringify({ name: clean(name) || "upload", parents: [folderId] }),
    cache: "no-store",
  });
  const loc = r.headers.get("location");
  if (!r.ok || !loc) {
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Google Drive wouldn't start the upload: ${j.error?.message ?? r.status}`);
  }
  return loc;
}

export interface DriveFile { id: string; name: string; mimeType: string; size?: string; parents?: string[]; webViewLink?: string; thumbnailLink?: string; trashed?: boolean }

export async function getFile(id: string): Promise<DriveFile> {
  const token = await driveToken();
  return drive<DriveFile>(token, "GET", `/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,parents,webViewLink,thumbnailLink,trashed`);
}

export async function trashFile(id: string): Promise<void> {
  const token = await driveToken();
  await drive(token, "PATCH", `/files/${encodeURIComponent(id)}`, { trashed: true });
}

/** Thumbnail image bytes (Drive's thumbnailLink needs the token). Null when Drive has none yet. */
export async function thumbnail(id: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const token = await driveToken();
  const f = await drive<DriveFile>(token, "GET", `/files/${encodeURIComponent(id)}?fields=thumbnailLink`);
  if (!f.thumbnailLink) return null;
  const url = f.thumbnailLink.replace(/=s\d+$/, "=s480");
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) return null;
  return { body: await r.arrayBuffer(), type: r.headers.get("content-type") ?? "image/jpeg" };
}

// ---------------------------------------------------------------------------
// Prep docs (SirFelix 2026-12-19): Google Docs, Sheets, Slides and folders in a
// "Prep" folder inside the event's folder, shared with exactly the people the
// portal lets see them.
// ---------------------------------------------------------------------------
export const GOOGLE_MIME = {
  doc: "application/vnd.google-apps.document",
  sheet: "application/vnd.google-apps.spreadsheet",
  slides: "application/vnd.google-apps.presentation",
  folder: FOLDER,
} as const;

export function kindOfMime(mime: string): "doc" | "sheet" | "slides" | "folder" | "file" {
  const hit = (Object.entries(GOOGLE_MIME) as [keyof typeof GOOGLE_MIME, string][]).find(([, m]) => m === mime);
  return hit ? hit[0] : "file";
}

/** The event's Prep folder, or Wrap-up for docs from after the event (made on first use). */
export async function prepFolder(ev: Parameters<typeof eventFolder>[0], stage: DocStage = "prep"): Promise<string> {
  const folder = await eventFolder(ev);
  const token = await driveToken();
  return findOrMakeFolder(token, stage === "after" ? "Wrap-up" : "Prep", folder);
}

/**
 * A new Google file in the folder. Docs start from HTML and Sheets from CSV
 * (Drive converts them); Slides and folders start empty.
 */
export async function createGoogleFile(parent: string, name: string, kind: keyof typeof GOOGLE_MIME, content?: string): Promise<DriveFile> {
  const token = await driveToken();
  const meta = { name: clean(name) || "Untitled", mimeType: GOOGLE_MIME[kind], parents: [parent] };
  if (!content || kind === "folder" || kind === "slides") {
    return drive<DriveFile>(token, "POST", "/files?fields=id,name,mimeType,webViewLink", meta);
  }
  const boundary = `prep${Math.random().toString(36).slice(2)}`;
  const type = kind === "doc" ? "text/html" : "text/csv";
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`
    + `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  const r = await fetch(`${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
    cache: "no-store",
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new GoogleError(j.error?.message || `Drive error ${r.status}`, r.status);
  }
  return (await r.json()) as DriveFile;
}

/** Copy a file into a folder (folders can't be copied by Drive; those get a new empty folder). */
export async function copyInto(id: string, parent: string, name: string): Promise<DriveFile> {
  const token = await driveToken();
  const src = await drive<DriveFile>(token, "GET", `/files/${encodeURIComponent(id)}?fields=id,mimeType,trashed`);
  if (src.mimeType === FOLDER) return drive<DriveFile>(token, "POST", "/files?fields=id,name,mimeType,webViewLink", { name: clean(name), mimeType: FOLDER, parents: [parent] });
  return drive<DriveFile>(token, "POST", `/files/${encodeURIComponent(id)}/copy?fields=id,name,mimeType,webViewLink`, { name: clean(name), parents: [parent] });
}

export async function renameFile(id: string, name: string): Promise<void> {
  const token = await driveToken();
  await drive(token, "PATCH", `/files/${encodeURIComponent(id)}`, { name: clean(name) });
}

/** The file id in a Drive / Docs / Sheets / Slides link, or null. */
export function driveIdFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (!/(^|\.)google\.com$/.test(u.hostname)) return null;
    const m = u.pathname.match(/\/(?:d|folders)\/([A-Za-z0-9_-]{10,})/);
    return m?.[1] ?? u.searchParams.get("id");
  } catch {
    return null;
  }
}

export type Grants = Record<string, { p: string; r: "reader" | "writer" }>;

/**
 * Make the app's grants on a file match `want` (email → role). Only grants the
 * app made (in `have`) are ever changed or removed. Google sends no email.
 * Returns the new grants and the emails that failed (with Google's reason).
 */
export async function syncGrants(fileId: string, want: Map<string, "reader" | "writer">, have: Grants): Promise<{ grants: Grants; failed: { email: string; error: string }[] }> {
  const token = await driveToken();
  const grants: Grants = { ...have };
  const failed: { email: string; error: string }[] = [];
  const f = encodeURIComponent(fileId);
  for (const [email, g] of Object.entries(have)) {
    if (want.has(email)) continue;
    try {
      await drive(token, "DELETE", `/files/${f}/permissions/${encodeURIComponent(g.p)}`);
    } catch (e) {
      if (!(e instanceof GoogleError && e.status === 404)) { failed.push({ email, error: e instanceof Error ? e.message : String(e) }); continue; }
    }
    delete grants[email];
  }
  for (const [email, role] of want) {
    const g = grants[email];
    if (g?.r === role) continue;
    try {
      if (g) {
        await drive(token, "PATCH", `/files/${f}/permissions/${encodeURIComponent(g.p)}`, { role });
        grants[email] = { p: g.p, r: role };
      } else {
        const p = await drive<{ id: string }>(token, "POST", `/files/${f}/permissions?sendNotificationEmail=false&fields=id`, { type: "user", role, emailAddress: email });
        grants[email] = { p: p.id, r: role };
      }
    } catch (e) {
      failed.push({ email, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { grants, failed };
}
