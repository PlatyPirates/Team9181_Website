"use server";
import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { dropAppFiles } from "@/lib/app-files";
import { requireMember } from "@/lib/auth";
import { TRN_CONTENT_TAG, getTrnContext, publishedContent, signPaths } from "@/lib/training-server";
import { AREAS, BADGE_ICONS, cleanDraft, uploadPaths, type EmbedResolved, type QResult } from "@/lib/training";
import { notifyAssigned, notifyClaim, notifyDecision, notifyReview, notifyUpdated } from "@/lib/training-notify";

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

export async function publishModule(moduleId: string, draft: unknown, note: string, tellFinishers = false): Promise<SaveResult & { version?: number }> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const saved = await sb.rpc("trn_save_draft", { mod: moduleId, p_draft: cleanDraft(draft, moduleId) });
  if (saved.error) return { error: clean(saved.error) };
  if (saved.data) return { lockedBy: saved.data as string };
  const { data, error } = await sb.rpc("trn_publish", { mod: moduleId, p_note: note.slice(0, 300) });
  if (error) return { error: clean(error) };
  if (tellFinishers) after(() => notifyUpdated(moduleId, note.slice(0, 300)));
  updateTag(TRN_CONTENT_TAG);
  refresh();
  return { ok: true, version: data as number, savedAt: new Date().toISOString() };
}

export async function requestReview(moduleId: string, note: string, cancel = false): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_request_review", { mod: moduleId, p_note: note.slice(0, 500), cancel });
  if (error) return { error: clean(error) };
  if (!cancel) {
    const { data: { user } } = await sb.auth.getUser();
    if (user) after(() => notifyReview(moduleId, user.id, note.slice(0, 500)));
  }
  refresh();
  return { ok: true };
}

export async function setModuleStatus(moduleId: string, status: "draft" | "published" | "archived"): Promise<SaveResult> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_set_status", { mod: moduleId, p_status: status });
  if (error) return { error: clean(error) };
  updateTag(TRN_CONTENT_TAG); // shared sections that embed this module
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
  await dropAppFiles("training", `modules/${moduleId}`).catch(() => undefined);
  try {
    const admin = createAdminClient();
    const { data: files } = await admin.storage.from("training").list(`modules/${moduleId}`, { limit: 1000 });
    if (files?.length) await admin.storage.from("training").remove(files.map((f) => `modules/${moduleId}/${f.name}`));
  } catch {
    // Leftover files are harmless.
  }
  updateTag(TRN_CONTENT_TAG); // shared sections that embed this module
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

/** Embed picker: a published module's sections, and one section's blocks (with signed file links). */
export async function loadEmbed(moduleId: string, sectionId?: string): Promise<{
  sections?: { id: string; title: string }[]; resolved?: EmbedResolved | null; urls?: Record<string, string>; error?: string;
}> {
  await requireMember();
  if (!UUID.test(moduleId)) return { error: "Unknown module." };
  const sb = await createClient();
  const c = await publishedContent(sb, moduleId);
  if (!c) return { error: "That module isn't published." };
  const sections = c.content.sections.map((s) => ({ id: s.id, title: s.title }));
  if (!sectionId) return { sections };
  const { data } = await sb.rpc("trn_embed_section", { mod: moduleId, p_section: sectionId });
  const resolved = (data as EmbedResolved | null) ?? null;
  const urls = resolved ? await signPaths(sb, uploadPaths([{ id: "", title: "", blocks: resolved.blocks }])) : {};
  return { sections, resolved, urls };
}

// ---------------------------------------------------------------- quizzes, checks, hands-on tasks

const BLOCK_ID = /^[a-z0-9]{1,24}$/i;
type Status = string | null;

export async function quizStart(moduleId: string, blockId: string): Promise<{ attemptId?: string; questionIds?: string[]; error?: string }> {
  await requireMember();
  if (!UUID.test(moduleId) || !BLOCK_ID.test(blockId)) return { error: "Unknown quiz." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_quiz_start", { mod: moduleId, p_block: blockId });
  if (error || !data) return { error: clean(error) };
  const d = data as { attempt_id: string; question_ids: string[] };
  return { attemptId: d.attempt_id, questionIds: d.question_ids };
}

export interface QuizResult { score?: number; passed?: boolean; pass_pct?: number; results?: QResult[]; status?: Status; error?: string }

export async function quizSubmit(attemptId: string, answers: Record<string, string | string[]>): Promise<QuizResult> {
  await requireMember();
  if (!UUID.test(attemptId)) return { error: "Unknown attempt." };
  const tidy: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(answers ?? {}).slice(0, 100)) {
    if (!BLOCK_ID.test(k)) continue;
    tidy[k] = Array.isArray(v) ? v.slice(0, 12).map((x) => String(x).slice(0, 40)) : String(v).slice(0, 300);
  }
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_quiz_submit", { p_attempt: attemptId, p_answers: tidy });
  if (error || !data) return { error: clean(error) };
  const r = data as QuizResult;
  if (r.status === "completed" || r.status === "ready") refresh();
  return { ...r, score: Number(r.score) };
}

export async function checkAnswer(moduleId: string, blockId: string, answer: string | string[]): Promise<{ result?: QResult; error?: string }> {
  await requireMember();
  if (!UUID.test(moduleId) || !BLOCK_ID.test(blockId)) return { error: "Unknown question." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_check_answer", { mod: moduleId, p_block: blockId, p_answer: Array.isArray(answer) ? answer.slice(0, 12) : String(answer).slice(0, 300) });
  if (error || !data) return { error: clean(error) };
  return { result: data as QResult };
}

export async function claimTask(moduleId: string, blockId: string, note: string, evidencePath: string | null): Promise<{ status?: Status; error?: string }> {
  const me = await requireMember();
  if (!UUID.test(moduleId) || !BLOCK_ID.test(blockId)) return { error: "Unknown task." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_task_claim", { mod: moduleId, p_block: blockId, p_note: note.slice(0, 500), p_evidence: evidencePath || null });
  if (error) return { error: clean(error) };
  after(() => notifyClaim(me.id, moduleId));
  refresh();
  return { status: (data as string | null) ?? null };
}

export async function decideClaim(claimId: string, approve: boolean, note: string): Promise<{ status?: Status; error?: string }> {
  await requireMember();
  if (!UUID.test(claimId)) return { error: "Unknown sign-off." };
  const sb = await createClient();
  const { data: c } = await sb.from("trn_task_claims").select("member_id, module_id").eq("id", claimId).maybeSingle();
  const { data, error } = await sb.rpc("trn_task_decide", { p_claim: claimId, approve, p_note: note.slice(0, 500) });
  if (error) return { error: clean(error) };
  if (c) after(() => notifyDecision(c.member_id as string, c.module_id as string, approve, note.trim() || null, data as string | null));
  refresh();
  return { status: (data as string | null) ?? null };
}

export async function signOffNow(learnerId: string, moduleId: string, blockId: string, note: string): Promise<{ status?: Status; error?: string }> {
  await requireMember();
  if (!UUID.test(learnerId) || !UUID.test(moduleId) || !BLOCK_ID.test(blockId)) return { error: "Unknown task." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_task_signoff", { learner: learnerId, mod: moduleId, p_block: blockId, p_note: note.slice(0, 500) });
  if (error) return { error: clean(error) };
  after(() => notifyDecision(learnerId, moduleId, true, note.trim() || null, data as string | null));
  refresh();
  return { status: (data as string | null) ?? null };
}

// ---------------------------------------------------------------- tracks

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;
const slugify = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "track";

export async function createTrack(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireMember("/portal/training/tracks");
  const ctx = await getTrnContext(me);
  if (!ctx.can("publish")) return { error: "You don't have permission to make tracks." };
  const title = str(fd, "title", 140);
  const area = str(fd, "area", 40);
  if (!title) return { error: "Give the track a title." };
  if (!area) return { error: "Pick an area." };
  const sb = await createClient();
  let slug = slugify(title);
  const { data: taken } = await sb.from("trn_tracks").select("slug").like("slug", `${slug}%`);
  const used = new Set((taken ?? []).map((t) => t.slug as string));
  for (let i = 2; used.has(slug); i++) slug = `${slugify(title).slice(0, 55)}-${i}`;
  const { data, error } = await sb.from("trn_tracks").insert({ slug, title, areas: [area], created_by: me.id, updated_by: me.id }).select("id").single();
  if (error || !data) return { error: clean(error) };
  refresh();
  redirect(`/portal/training/tracks/${data.id as string}`);
}

export interface TrackInput {
  title: string; summary: string; slug: string; areas: string[]; sequential: boolean; status: "draft" | "published" | "archived";
  badge_id: string | null;
  items: { module_id: string; required: boolean }[];
}

export async function saveTrack(trackId: string, t: TrackInput): Promise<ActionState> {
  const me = await requireMember();
  if (!UUID.test(trackId)) return { error: "Unknown track." };
  const title = String(t.title ?? "").trim().slice(0, 140);
  if (!title) return { error: "Give the track a title." };
  const slug = String(t.slug ?? "").trim().toLowerCase();
  if (!SLUG.test(slug)) return { error: "The link name can use lowercase letters, numbers and dashes." };
  const areas = Array.from(new Set((t.areas ?? []).filter((a) => AREAS.some((x) => x.value === a))));
  if (!areas.length) return { error: "Pick at least one area." };
  const items = (t.items ?? []).filter((i) => UUID.test(i.module_id)).slice(0, 60);
  if (new Set(items.map((i) => i.module_id)).size !== items.length) return { error: "A module is in the track twice." };
  if (t.status === "published" && !items.length) return { error: "Add at least one module before publishing." };
  const sb = await createClient();
  const { error } = await sb.from("trn_tracks").update({
    title, slug, areas, summary: String(t.summary ?? "").trim().slice(0, 600) || null,
    sequential: !!t.sequential, badge_id: t.badge_id && UUID.test(t.badge_id) ? t.badge_id : null, status: ["draft", "published", "archived"].includes(t.status) ? t.status : "draft",
    updated_by: me.id, updated_at: new Date().toISOString(),
  }).eq("id", trackId);
  if (error) return { error: error.code === "23505" ? "Another track already uses that link name." : clean(error) };
  const del = await sb.from("trn_track_items").delete().eq("track_id", trackId);
  if (del.error) return { error: clean(del.error) };
  if (items.length) {
    const ins = await sb.from("trn_track_items").insert(items.map((i, n) => ({ track_id: trackId, module_id: i.module_id, position: n, required: i.required !== false })));
    if (ins.error) return { error: clean(ins.error) };
  }
  if (t.status === "published" && t.badge_id) await sb.rpc("trn_backfill_track", { tr: trackId });
  refresh();
  return { ok: true, savedAt: Date.now() };
}

export async function deleteTrack(trackId: string): Promise<void> {
  await requireMember();
  if (!UUID.test(trackId)) return;
  const sb = await createClient();
  const { error } = await sb.from("trn_tracks").delete().eq("id", trackId);
  if (error) redirect(`/portal/training/tracks/${trackId}?error=${encodeURIComponent(clean(error))}`);
  refresh();
  redirect("/portal/training/tracks");
}

// ---------------------------------------------------------------- assignments

export async function createAssignment(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireMember("/portal/training/assign");
  const ctx = await getTrnContext(me);
  if (!ctx.can("assign")) return { error: "You don't have permission to assign training." };
  const target = str(fd, "target", 80);
  const [kindT, id] = target.split(":");
  if (!id || !UUID.test(id) || (kindT !== "m" && kindT !== "t")) return { error: "Pick a module or track." };
  const kind = str(fd, "audience", 20);
  const value = kind === "member" ? str(fd, "member", 40) : kind === "subteam" ? str(fd, "subteam", 60) : kind === "cohort" ? str(fd, "cohort", 40) : null;
  const due = str(fd, "due_on", 10);
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { error: "Pick a valid due date." };
  const sb = await createClient();
  const { data, error } = await sb.rpc("trn_assign", {
    p_module: kindT === "m" ? id : null, p_track: kindT === "t" ? id : null,
    p_kind: kind, p_value: value, p_priority: str(fd, "priority", 20), p_due: due || null, p_note: str(fd, "note", 500),
  });
  if (error || !data) return { error: clean(error) };
  if (fd.get("notify") === "on") after(() => notifyAssigned(data as string));
  refresh();
  redirect(`/portal/training/assign/${data as string}`);
}

export async function archiveAssignment(assignmentId: string, archive: boolean): Promise<void> {
  await requireMember();
  if (!UUID.test(assignmentId)) return;
  const sb = await createClient();
  await sb.from("trn_assignments").update({ archived_at: archive ? new Date().toISOString() : null }).eq("id", assignmentId);
  refresh();
}

export async function setParentAlerts(on: boolean): Promise<ActionState> {
  const me = await requireMember("/portal/training/progress");
  const sb = await createClient();
  const { error } = await sb.from("notification_prefs").upsert({ user_id: me.id, trn_parent: on }, { onConflict: "user_id" });
  if (error) return { error: clean(error) };
  return { ok: true };
}

export async function setTrainingAlerts(email: boolean, push: boolean): Promise<ActionState> {
  const me = await requireMember("/portal/training");
  const sb = await createClient();
  const { error } = await sb.from("notification_prefs").upsert({ user_id: me.id, trn_email: email, trn_push: push }, { onConflict: "user_id" });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- badges

function badgeFields(fd: FormData) {
  const days = str(fd, "valid_days", 5);
  const n = days ? parseInt(days, 10) : null;
  return {
    name: str(fd, "name", 80),
    description: str(fd, "description", 300) || null,
    icon: BADGE_ICONS.some((b) => b.value === str(fd, "icon", 30)) ? str(fd, "icon", 30) : "star",
    color: /^#[0-9a-f]{6}$/i.test(str(fd, "color", 7)) ? str(fd, "color", 7) : "#b45309",
    valid_days: n && n >= 1 && n <= 3650 ? n : null,
  };
}

export async function saveBadge(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireMember("/portal/training/badges");
  const ctx = await getTrnContext(me);
  if (!ctx.can("badges")) return { error: "You don't have permission to manage badges." };
  const f = badgeFields(fd);
  if (!f.name) return { error: "Give the badge a name." };
  const id = str(fd, "id", 40);
  const sb = await createClient();
  const { data, error } = id && UUID.test(id)
    ? await sb.from("trn_badges").update(f).eq("id", id).select("id").single()
    : await sb.from("trn_badges").insert({ ...f, created_by: me.id }).select("id").single();
  if (error || !data) return { error: error?.code === "23505" ? "Another badge already has that name." : clean(error) };
  refresh();
  if (!id) redirect(`/portal/training/badges/${data.id as string}`);
  return { ok: true, savedAt: Date.now() };
}

export async function deleteBadge(badgeId: string): Promise<void> {
  await requireMember();
  if (!UUID.test(badgeId)) return;
  const sb = await createClient();
  await sb.from("trn_badges").delete().eq("id", badgeId);
  refresh();
  redirect("/portal/training/badges");
}

export async function awardBadge(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireMember();
  const badge = str(fd, "badge", 40);
  const member = str(fd, "member", 40);
  if (!UUID.test(badge) || !UUID.test(member)) return { error: "Pick a person." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_award_badge", { p_member: member, p_badge: badge, p_note: str(fd, "note", 300) });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true, savedAt: Date.now(), message: "Awarded" };
}

export async function removeBadge(memberId: string, badgeId: string): Promise<void> {
  await requireMember();
  if (!UUID.test(memberId) || !UUID.test(badgeId)) return;
  const sb = await createClient();
  await sb.rpc("trn_remove_badge", { p_member: memberId, p_badge: badgeId });
  refresh();
}

export async function renewTrack(trackId: string): Promise<void> {
  await requireMember();
  if (!UUID.test(trackId)) return;
  const sb = await createClient();
  const { error } = await sb.rpc("trn_renew_track", { p_track: trackId });
  const { data: t } = await sb.from("trn_tracks").select("slug").eq("id", trackId).maybeSingle();
  refresh();
  redirect(`/portal/training/t/${(t?.slug as string) ?? ""}${error ? `?error=${encodeURIComponent(clean(error))}` : "?renewing=1"}`);
}

export async function resetQuiz(learnerId: string, moduleId: string, blockId: string): Promise<{ error?: string; ok?: boolean }> {
  await requireMember();
  if (!UUID.test(learnerId) || !UUID.test(moduleId) || !BLOCK_ID.test(blockId)) return { error: "Unknown quiz." };
  const sb = await createClient();
  const { error } = await sb.rpc("trn_quiz_reset", { learner: learnerId, mod: moduleId, p_block: blockId });
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------- calendar links

export async function linkEventModule(eventId: string, moduleId: string, on: boolean): Promise<{ error?: string; ok?: boolean }> {
  const me = await requireMember();
  if (!UUID.test(eventId) || !UUID.test(moduleId)) return { error: "Unknown event or module." };
  const sb = await createClient();
  const { error } = on
    ? await sb.from("trn_event_modules").insert({ event_id: eventId, module_id: moduleId, added_by: me.id })
    : await sb.from("trn_event_modules").delete().eq("event_id", eventId).eq("module_id", moduleId);
  if (error) return { error: error.code === "23505" ? "Already linked." : clean(error) };
  return { ok: true };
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
  const jobs = fd.get("jobs") ? { badge_alerts_frequent: fd.get("badge_alerts_frequent") === "on", due_alerts_frequent: fd.get("due_alerts_frequent") === "on" } : {};
  const { error } = await sb.from("trn_settings").update({ upload_mb: mb, ...jobs, updated_by: me.id, updated_at: new Date().toISOString() }).eq("id", true);
  if (error) return { error: clean(error) };
  refresh();
  return { ok: true, savedAt: Date.now() };
}
