"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember } from "@/lib/auth";
import { getTrnContext } from "@/lib/training-server";
import { AREAS, cleanDraft } from "@/lib/training";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const str = (fd: FormData, k: string, max = 400) => String(fd.get(k) ?? "").trim().slice(0, max);
const clean = (e: { message?: string } | null | undefined) => (e?.message ?? "Couldn't save.").replace(/^.*?ERROR:\s*/, "");
const refresh = () => revalidatePath("/portal/training", "layout");

// ---------------------------------------------------------------- authoring

export async function createModule(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireMember("/portal/training/manage");
  const ctx = await getTrnContext(me);
  if (!ctx.can("author")) return { error: "You don't have permission to write modules." };
  const title = str(fd, "title", 140);
  const area = str(fd, "area", 40);
  if (!title) return { error: "Give the module a title." };
  if (!area) return { error: "Pick an area." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_create_module", { p_title: title, p_areas: [area] });
  if (error || !data) return { error: clean(error) };
  refresh();
  redirect(`/portal/training/edit/${data as string}`);
}

export interface SaveResult { ok?: boolean; error?: string; lockedBy?: string; savedAt?: string }

/** Autosave. Returns lockedBy when someone else holds the edit lock. */
export async function saveDraft(moduleId: string, draft: unknown): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_save_draft", { mod: moduleId, p_draft: cleanDraft(draft, moduleId) });
  if (error) return { error: clean(error) };
  if (data) return { lockedBy: data as string };
  return { ok: true, savedAt: new Date().toISOString() };
}

/** Take (force) or check the edit lock. */
export async function takeLock(moduleId: string, force: boolean): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_lock", { mod: moduleId, force });
  if (error) return { error: clean(error) };
  return data ? { lockedBy: data as string } : { ok: true };
}

export async function publishModule(moduleId: string, draft: unknown, note: string): Promise<SaveResult & { version?: number }> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const saved = await sb.rpc("trn_save_draft", { mod: moduleId, p_draft: cleanDraft(draft, moduleId) });
  if (saved.error) return { error: clean(saved.error) };
  if (saved.data) return { lockedBy: saved.data as string };
  const { data, error } = await sb.rpc("trn_publish", { mod: moduleId, p_note: note.slice(0, 300) });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true, version: data as number, savedAt: new Date().toISOString() };
}

export async function requestReview(moduleId: string, note: string, cancel = false): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_request_review", { mod: moduleId, p_note: note.slice(0, 500), cancel });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true };
}

export async function setModuleStatus(moduleId: string, status: "draft" | "published" | "archived"): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_set_status", { mod: moduleId, p_status: status });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true };
}

export async function restoreVersion(moduleId: string, versionId: string): Promise<void> {
  await requireMember();
  if (!UUID.test(versionId) || !UUID.test(moduleId)) return;
  const sb = await createClient();
  const { error } = await sb.rpc("trn_restore_version", { p_version: versionId });
  if (error) redirect(`/portal/training/edit/${moduleId}/history?error=${encodeURIComponent(clean(error))}`);
  refresh();
  redirect(`/portal/training/edit/${moduleId}?restored=1`);
}

export async function deleteModule(moduleId: string): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_delete_module", { mod: moduleId });
  if (error) return { error: clean(error) };
  // The function checked the caller's rights; tidy the module's uploads with the service client.
  try {
    const admin = createAdminClient();
    const { data: files } = await admin.storage.from("training").list(`modules/${moduleId}`, { limit: 1000 });
    if (files?.length) await admin.storage.from("training").remove(files.map((f) => `modules/${moduleId}/${f.name}`));
  } catch {
    // Leftover files are harmless.
  }
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- learning

export async function viewSection(moduleId: string, sectionId: string): Promise<{ status?: string | null }> {
  await requireMember();
  if (!UUID.test(moduleId) || !/^[a-z0-9]{1,24}$/i.test(sectionId)) return {};
  const sb = await createClient();
  const { data } = await sb.rpc("trn_view_section", { mod: moduleId, p_section: sectionId });
  if (data === "completed") refresh();
  return { status: (data as string | null) ?? null };
}

export async function heartbeat(moduleId: string, seconds: number): Promise<void> {
  await requireMember();
  if (!UUID.test(moduleId)) return;
  const sb = await createClient();
  await sb.rpc("trn_heartbeat", { mod: moduleId, p_seconds: Math.max(0, Math.min(90, Math.round(seconds))) });
}

// ---------------------------------------------------------------- admin

export async function setAreaGrant(userId: string, area: string, on: boolean): Promise<ActionState> {
  const me = await requireMember("/portal/training/admin/areas");
  const ctx = await getTrnContext(me);
  if (!ctx.can("manage_areas")) return { error: "You don't have permission to do that." };
  if (!UUID.test(userId) || !AREAS.some((a) => a.value === area)) return { error: "Unknown person or area." };
  const sb = await createClient();
  const { error } = on
    ? await sb.from("trn_member_areas").upsert({ user_id: userId, area, set_by: me.id, set_at: new Date().toISOString() })
    : await sb.from("trn_member_areas").delete().eq("user_id", userId).eq("area", area);
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true };
}

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireMember("/portal/training/admin/settings");
  const ctx = await getTrnContext(me);
  if (!ctx.can("settings")) return { error: "You don't have permission to do that." };
  const mb = parseInt(str(fd, "upload_mb", 4), 10);
  if (!Number.isFinite(mb) || mb < 1 || mb > 50) return { error: "Pick a size from 1 to 50 MB." };
  const sb = await createClient();
  const { error } = await sb.from("trn_settings").update({ upload_mb: mb, updated_by: me.id, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true, savedAt: Date.now() };
}
