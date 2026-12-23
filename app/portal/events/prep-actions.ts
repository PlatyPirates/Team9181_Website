"use server";
// Team Events prep docs: create from a template, link, copy from a past event,
// change who can see them, remove. Drive sharing follows the portal setting.
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember } from "@/lib/auth";
import type { DocAudience, DocKind, DocStage, LibraryDoc } from "@/lib/events";
import { copyInto, createGoogleFile, driveIdFromUrl, getFile, kindOfMime, prepFolder, renameFile, syncGrants, trashFile, type Grants } from "@/lib/events-drive";
import { AFTER_TEMPLATES, PREP_TEMPLATES, syncDoc } from "@/lib/events-prep";
import type { ActionState } from "./actions";

const UUID = /^[0-9a-f-]{36}$/i;
const AUDIENCES: DocAudience[] = ["team", "going", "select", "mentors", "leads"];
const msgOf = (e: unknown) =>
  (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "Couldn't save.").replace(/^.*?ERROR:\s*/, "");
const err = (e: unknown): ActionState => ({ error: msgOf(e) });

export interface DocAccess { audience: DocAudience; include_parents: boolean; others_edit: boolean; people: string[] }

async function guard(eventId: string) {
  await requireMember("/portal/events");
  const sb = await createClient();
  if (!UUID.test(eventId)) throw new Error("Unknown event.");
  const { data } = await sb.rpc("evt_manages", { e: eventId });
  if (data !== true) throw new Error("Only the event's organizers can change its docs.");
  const { data: { user } } = await sb.auth.getUser();
  return { sb, admin: createAdminClient(), uid: user!.id };
}

async function eventFor(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { data } = await admin.from("evt_events").select("id, title, starts_at, type_key, drive_folder_id, drive_folder_picked").eq("id", id).single();
  return data as { id: string; title: string; starts_at: string; type_key: string; drive_folder_id: string | null; drive_folder_picked: boolean };
}

function access(a: DocAccess) {
  return {
    audience: AUDIENCES.includes(a.audience) ? a.audience : "team",
    include_parents: a.audience === "mentors" && !!a.include_parents,
    others_edit: !!a.others_edit,
  };
}

async function setPeople(admin: ReturnType<typeof createAdminClient>, docId: string, a: DocAccess) {
  await admin.from("evt_doc_people").delete().eq("doc_id", docId);
  const ids = a.audience === "select" ? Array.from(new Set(a.people.filter((x) => UUID.test(x)))).slice(0, 300) : [];
  if (ids.length) await admin.from("evt_doc_people").insert(ids.map((member_id) => ({ doc_id: docId, member_id })));
}

async function nextSort(admin: ReturnType<typeof createAdminClient>, eventId: string) {
  const { count } = await admin.from("evt_docs").select("id", { count: "exact", head: true }).eq("event_id", eventId);
  return count ?? 0;
}

/** Save the row, pick people, share in Drive. Sharing problems are reported, not fatal. */
async function finish(admin: ReturnType<typeof createAdminClient>, eventId: string, docId: string, a: DocAccess, message: string): Promise<ActionState> {
  await setPeople(admin, docId, a);
  let note = "";
  try {
    const r = await syncDoc(docId);
    if (r.failed) note = ` Couldn't share it with ${r.failed} ${r.failed === 1 ? "person" : "people"} in Drive; see the note on the doc.`;
  } catch (e) {
    note = ` It isn't shared in Drive yet (${msgOf(e)}). It will try again on the next background run.`;
  }
  revalidatePath(`/portal/events/${eventId}`);
  return { ok: true, message: message + note };
}

/** New Google Doc / Sheet / Slides / folder from a template, in the event's Prep (or Wrap-up) folder. */
export async function createPrepDoc(eventId: string, template: string, name: string, a: DocAccess, stage: DocStage = "prep"): Promise<ActionState> {
  try {
    const { admin, uid } = await guard(eventId);
    const after = stage === "after";
    const t = (after ? AFTER_TEMPLATES : PREP_TEMPLATES).find((x) => x.key === template);
    if (!t) return { error: "Pick a kind of doc." };
    const ev = await eventFor(admin, eventId);
    const title = name.trim().slice(0, 200) || `${t.label} – ${ev.title}`;
    const folder = await prepFolder(ev, after ? "after" : "prep");
    const f = await createGoogleFile(folder, title, t.kind, t.content);
    const url = f.webViewLink ?? `https://drive.google.com/open?id=${f.id}`;
    const { data, error } = await admin.from("evt_docs").insert({
      event_id: eventId, stage: after ? "after" : "prep", name: title, kind: t.kind, template: t.key, drive_file_id: f.id, url, about: t.about || null,
      ...access(a), sort: await nextSort(admin, eventId), created_by: uid,
    }).select("id").single();
    if (error) throw error;
    return finish(admin, eventId, data.id as string, a, `Made "${title}".`);
  } catch (e) {
    return err(e);
  }
}

/** Add a Drive file or any https link someone already has. */
export async function linkPrepDoc(eventId: string, url: string, name: string, about: string, a: DocAccess, stage: DocStage = "prep"): Promise<ActionState> {
  try {
    const { admin, uid } = await guard(eventId);
    const u = url.trim();
    if (!/^https:\/\/\S+$/i.test(u) || u.length > 2000) return { error: "Paste a link that starts with https://" };
    const id = driveIdFromUrl(u);
    let kind: DocKind = "link";
    let title = name.trim().slice(0, 200);
    if (id) {
      try {
        const f = await getFile(id);
        if (f.trashed) return { error: "That file is in the Drive trash." };
        kind = kindOfMime(f.mimeType);
        title ||= f.name.slice(0, 200);
      } catch {
        return { error: "The team Google account can't open that file. Move it into the Team 9181 Shared drive or share it with the team account, then try again." };
      }
    }
    if (!title) return { error: "Give it a name." };
    const { data, error } = await admin.from("evt_docs").insert({
      event_id: eventId, stage: stage === "after" ? "after" : "prep", name: title, kind, drive_file_id: id, url: u, about: about.trim().slice(0, 500) || null,
      ...access(a), sort: await nextSort(admin, eventId), created_by: uid,
    }).select("id").single();
    if (error) throw error;
    return finish(admin, eventId, data.id as string, a, `Added "${title}".`);
  } catch (e) {
    return err(e);
  }
}

/** Copy a past event's Drive file into this event's Prep folder (plain links are just linked again). */
export async function reusePrepDoc(eventId: string, sourceId: string, a: DocAccess): Promise<ActionState> {
  try {
    const { sb, admin, uid } = await guard(eventId);
    if (!UUID.test(sourceId)) return { error: "Unknown doc." };
    // Read through the person's own access: they can only reuse docs they can see.
    const { data: src } = await sb.from("evt_docs").select("id, event_id, name, kind, template, drive_file_id, url, about").eq("id", sourceId).maybeSingle();
    if (!src) return { error: "You can't see that doc." };
    const ev = await eventFor(admin, eventId);
    let row: { name: string; kind: DocKind; drive_file_id: string | null; url: string };
    if (src.drive_file_id) {
      const { data: old } = await admin.from("evt_events").select("title").eq("id", src.event_id).single();
      const oldTitle = (old?.title as string | undefined) ?? "";
      const name = (oldTitle && (src.name as string).includes(oldTitle) ? (src.name as string).replace(oldTitle, ev.title) : `${src.name} – ${ev.title}`).slice(0, 200);
      const f = await copyInto(src.drive_file_id as string, await prepFolder(ev), name);
      row = { name, kind: src.kind as DocKind, drive_file_id: f.id, url: f.webViewLink ?? `https://drive.google.com/open?id=${f.id}` };
    } else {
      row = { name: src.name as string, kind: src.kind as DocKind, drive_file_id: null, url: src.url as string };
    }
    const { data, error } = await admin.from("evt_docs").insert({
      event_id: eventId, ...row, template: src.template, about: src.about, copied_from: src.id,
      ...access(a), sort: await nextSort(admin, eventId), created_by: uid,
    }).select("id").single();
    if (error) throw error;
    return finish(admin, eventId, data.id as string, a, src.drive_file_id ? `Copied "${row.name}" into this event.` : `Linked "${row.name}".`);
  } catch (e) {
    return err(e);
  }
}

/** Rename, describe, or change who can see a doc. */
export async function updatePrepDoc(eventId: string, docId: string, name: string, about: string, a: DocAccess): Promise<ActionState> {
  try {
    const { admin } = await guard(eventId);
    const { data: d } = await admin.from("evt_docs").select("id, name, drive_file_id, kind").eq("id", docId).eq("event_id", eventId).maybeSingle();
    if (!d) return { error: "That doc isn't on this event." };
    const title = name.trim().slice(0, 200);
    if (!title) return { error: "Give it a name." };
    if (title !== d.name && d.drive_file_id && d.kind !== "link") await renameFile(d.drive_file_id as string, title).catch(() => {});
    const { error } = await admin.from("evt_docs").update({
      name: title, about: about.trim().slice(0, 500) || null, ...access(a), updated_at: new Date().toISOString(), needs_sync: true,
    }).eq("id", docId);
    if (error) throw error;
    return finish(admin, eventId, docId, a, "Saved.");
  } catch (e) {
    return err(e);
  }
}

/** Take a doc off the event. With `trash`, the Drive file goes to the trash too (only files this event made or copied). */
export async function removePrepDoc(eventId: string, docId: string, trash: boolean): Promise<ActionState> {
  try {
    const { admin } = await guard(eventId);
    const { data: d } = await admin.from("evt_docs").select("id, drive_file_id, template, copied_from, shared_with").eq("id", docId).eq("event_id", eventId).maybeSingle();
    if (!d) return { error: "That doc isn't on this event." };
    const made = !!d.template || !!d.copied_from;
    if (d.drive_file_id) {
      if (trash && made) await trashFile(d.drive_file_id as string);
      else await syncGrants(d.drive_file_id as string, new Map(), (d.shared_with ?? {}) as Grants).catch(() => {});
    }
    await admin.from("evt_docs").delete().eq("id", docId);
    revalidatePath(`/portal/events/${eventId}`);
    return { ok: true, message: trash && made ? "Removed and moved to the Drive trash." : "Removed from the event." };
  } catch (e) {
    return err(e);
  }
}

/** Share again now (after fixing someone's Google account, for example). */
export async function resyncPrepDoc(eventId: string, docId: string): Promise<ActionState> {
  try {
    const { admin } = await guard(eventId);
    const { data: d } = await admin.from("evt_docs").select("id").eq("id", docId).eq("event_id", eventId).maybeSingle();
    if (!d) return { error: "That doc isn't on this event." };
    const r = await syncDoc(docId);
    revalidatePath(`/portal/events/${eventId}`);
    return r.failed ? { error: `Shared with ${r.shared}; ${r.failed} still failed.` } : { ok: true, message: `Shared with ${r.shared} ${r.shared === 1 ? "person" : "people"}.` };
  } catch (e) {
    return err(e);
  }
}

/** Prep docs from past events this person can see (same type first). */
export async function prepLibrary(eventId: string, search: string): Promise<{ docs: LibraryDoc[]; error?: string }> {
  try {
    await guard(eventId);
    const sb = await createClient();
    const { data, error } = await sb.rpc("evt_prep_library", { p_event: eventId, p_search: search.slice(0, 100) });
    if (error) throw error;
    return { docs: (data ?? []) as LibraryDoc[] };
  } catch (e) {
    return { docs: [], error: msgOf(e) };
  }
}
