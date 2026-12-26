import "server-only";
import { GoogleError } from "@/lib/calendar/google";
import { copyInto, drive, findOrMakeFolder } from "@/lib/events-drive";
import { fileName, trash, upload } from "@/lib/drive-io";
import type { createAdminClient } from "@/utils/supabase/admin";

// What visitors to the season pages get is never the team's own file, but a copy of it made when it was approved
// (0091_season_pages.sql). Google Docs, Sheets and Slides become PDFs. Only videos are opened to anyone with the link,
// because Google's player needs that, and only while a published page shows them. Everything else is handed out by the website itself (app/api/site).

type Admin = ReturnType<typeof createAdminClient>;
interface Job { key: string; src: string; mime: string | null; name: string; version: string; changed: boolean; /** The copy, when only sharing is left. */ had: string | null; /** An older version's copy. */ old: string | null; /** A video on a published page. */ open: boolean; /** Anyone with its link can watch the copy now. */ shared: boolean; tries: number }

const EXPORT_MAX = "Google can't turn it into a PDF, which only works up to 10 MB. Add a PDF of it instead.";
const enc = encodeURIComponent;
/** The link stops working for people outside the team. */
async function close(token: string, id: string) {
  try { await drive(token, "DELETE", `/files/${enc(id)}/permissions/anyoneWithLink`); } catch (e) { if (!(e instanceof GoogleError) || e.status !== 404) throw new Error(`A video that was taken off the website is still open to people with its link: ${why(e)}`); }
}
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function pdfOf(token: string, id: string): Promise<Uint8Array> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${enc(id)}/export?mimeType=${enc("application/pdf")}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) throw new Error(r.status === 403 ? EXPORT_MAX : `Google answered ${r.status}.`);
  return new Uint8Array(await r.arrayBuffer());
}

/** Makes the copies that are missing and clears away the ones that aren't public any more, until the time runs out. */
export async function syncSiteCopies(admin: Admin, token: string, until: number, background = false): Promise<{ made: number; left: boolean; error?: string }> {
  const { data, error } = await admin.rpc("site_copy_todo", { p_limit: 25, p_wait: background });
  if (error) return { made: 0, left: false, error: error.message };
  const todo = data as { make: Job[]; drop: { key: string; drive_id: string | null; shared: boolean }[] };
  let made = 0, bad: string | undefined, dir: string | null = null;
  for (const d of todo.drop) {
    if (Date.now() > until) return { made, left: true, error: bad };
    if (d.drive_id) {
      // The link has to stop working before the copy is forgotten.
      if (d.shared) try { await close(token, d.drive_id); } catch (e) { bad = why(e); continue; }
      await trash(token, d.drive_id);
    }
    await admin.from("site_copies").delete().eq("key", d.key);
  }
  for (const j of todo.make) {
    if (Date.now() > until) return { made, left: true, error: bad };
    const google = !!j.mime?.startsWith("application/vnd.google-apps."), video = !!j.mime?.startsWith("video/");
    const row = { key: j.key, version: j.version, drive_id: j.had, mime: google ? "application/pdf" : j.mime, name: google ? `${j.name}.pdf` : j.name, shared: !!j.had && j.shared, tries: j.tries + 1, error: null as string | null, at: new Date().toISOString() };
    try {
      if (!row.drive_id) {
        if (j.changed) { row.tries = 3; throw new Error("It changed in Google Drive before it could be copied. Approve it again."); }
        if (!dir) {
          const { data: s } = await admin.from("doc_settings").select("copies_dir").maybeSingle();
          dir = await findOrMakeFolder(token, "Website copies", (s?.copies_dir as string | null) ?? "root");
        }
        row.drive_id = google ? await upload(token, { name: fileName(row.name), parents: [dir], mimeType: "application/pdf" }, "application/pdf", await pdfOf(token, j.src)) : (await copyInto(j.src, dir, j.name)).id;
        made++;
      }
      if (row.shared && !j.open) { await close(token, row.drive_id!); row.shared = false; }
      if (j.open && !row.shared) {
        try { await drive(token, "POST", `/files/${enc(row.drive_id)}/permissions?sendNotificationEmail=false&fields=id`, { type: "anyone", role: "reader" }); }
        catch (e) { throw new Error(`Google wouldn't let people outside the team watch it (${why(e)}). Put it on YouTube and add that link to a page instead, or allow sharing outside in Google's settings.`); }
        row.shared = true;
      }
      row.tries = 0;
    } catch (e) { row.error = why(e).slice(0, 400); bad = `"${j.name}" isn't ready for the website: ${row.error}`; }
    const { error: no } = await admin.from("site_copies").upsert(row);
    if (no) { if (row.drive_id && row.drive_id !== j.had) await trash(token, row.drive_id); return { made, left: false, error: no.message }; }
    // The older version stays up until the new one is ready.
    if (j.old && row.drive_id) {
      if (video) await close(token, j.old).catch(() => undefined);
      await trash(token, j.old);
    }
  }
  return { made, left: todo.make.length + todo.drop.length >= 25, error: bad };
}
