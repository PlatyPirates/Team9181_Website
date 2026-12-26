import "server-only";
import { createHash } from "node:crypto";
import { GoogleError } from "@/lib/calendar/google";
import { drive } from "@/lib/events-drive";

// Small Google Drive helpers shared by Documentation and the apps that keep their uploads there.

const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const enc = encodeURIComponent;

/** Makes a file, or replaces what's in one (`id`). Returns its id. */
export async function upload(token: string, meta: Record<string, unknown>, mime: string, body: Uint8Array | string, id?: string): Promise<string> {
  const mark = `docs${crypto.randomUUID()}`, head = `--${mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${mark}\r\nContent-Type: ${mime}\r\n\r\n`;
  const r = await fetch(`${UPLOAD}${id ? `/${enc(id)}` : ""}?uploadType=multipart&supportsAllDrives=true&fields=id`, {
    method: id ? "PATCH" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${mark}` },
    body: Buffer.concat([Buffer.from(head), Buffer.from(body), Buffer.from(`\r\n--${mark}--`)]), cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!r.ok || !j.id) throw new GoogleError(j.error?.message ?? `Drive error ${r.status}`, r.status);
  return j.id;
}

export const trash = (token: string, id: string) => drive(token, "PATCH", `/files/${enc(id)}`, { trashed: true }).catch(() => undefined);
export const fileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "Untitled";

/** Copies a file from Supabase to a Drive folder. Only returns once Drive has exactly the same file, so the old one can go. */
export async function copyIn(token: string, url: string | undefined, name: string, dir: string): Promise<{ id: string; mime: string; size: number }> {
  const r = url ? await fetch(url, { cache: "no-store" }) : null;
  if (!r?.ok) throw new Error(`Supabase couldn't send ${name}.`);
  const bytes = new Uint8Array(await r.arrayBuffer()), mime = r.headers.get("content-type") ?? "application/octet-stream";
  const id = await upload(token, { name, parents: [dir] }, mime, bytes);
  const { md5Checksum } = await drive<{ md5Checksum?: string }>(token, "GET", `/files/${enc(id)}?fields=md5Checksum`);
  if (md5Checksum !== createHash("md5").update(bytes).digest("hex")) { await trash(token, id); throw new Error("Drive didn't get the whole file."); }
  return { id, mime, size: bytes.length };
}

/** Moves a file to another folder. One that someone deleted in Drive is passed over. */
export async function moveTo(token: string, id: string, from: string, to: string, name?: string): Promise<void> {
  await drive(token, "PATCH", `/files/${enc(id)}?${from === to ? "" : `addParents=${enc(to)}&removeParents=${enc(from)}&`}fields=id`, name ? { name } : {}).catch((e) => { if (!(e instanceof GoogleError) || e.status !== 404) throw e; });
}
