import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { MODULE_COLS, canSeeOthers, canWrite, type Content, type BadgeRow, type EmbedResolved, type MemberBadge, type Section, type ModuleRow, type ProgressRow, type TrnContext, type TrnPerm } from "@/lib/training";
import type { BlockStates, ClaimState } from "@/components/training/Interactive";

export { canSeeOthers, canWrite, editRights, writableAreas, type TrnContext } from "@/lib/training";

export type SB = Awaited<ReturnType<typeof createClient>>;

export const getTrnContext = cache(async (me: Member): Promise<TrnContext> => {
  const sb = await createClient();
  const [{ data: perms }, { data: areas }, { data: links }, { data: s }] = await Promise.all([
    sb.rpc("trn_my_perms"),
    sb.rpc("trn_areas_of", { uid: me.id }),
    sb.from("guardian_links").select("student_id").eq("parent_id", me.id).limit(1),
    sb.from("trn_settings").select("upload_mb").maybeSingle(),
  ]);
  const set = new Set<TrnPerm>(((perms as string[] | null) ?? []) as TrnPerm[]);
  return {
    me,
    perms: set,
    can: (p) => set.has(p),
    areas: (areas as string[] | null) ?? [],
    isGuardian: (links ?? []).length > 0,
    uploadMb: Number(s?.upload_mb ?? 25),
  };
});


/** Signed-in member + Training context. With `perm`, people without any of them go to Training home. */
export async function requireTrn(path: string, perm?: TrnPerm | TrnPerm[]) {
  const me = await requireMember(path);
  const ctx = await getTrnContext(me);
  if (!ctx.can("take") && !canWrite(ctx) && !canSeeOthers(ctx)) redirect("/portal");
  const need = perm == null ? [] : Array.isArray(perm) ? perm : [perm];
  if (need.length && !need.some((p) => ctx.can(p))) redirect("/portal/training");
  return ctx;
}

export async function loadModules(sb: SB, opts: { status?: ModuleRow["status"][]; ids?: string[] } = {}): Promise<ModuleRow[]> {
  let q = sb.from("trn_modules").select(MODULE_COLS);
  if (opts.status) q = q.in("status", opts.status);
  if (opts.ids) q = q.in("id", opts.ids.length ? opts.ids : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q.order("title");
  if (error) throw new Error(error.message);
  return (data ?? []) as ModuleRow[];
}

export async function myProgress(sb: SB, memberId: string): Promise<Map<string, ProgressRow>> {
  const { data } = await sb.from("trn_progress").select("*").eq("member_id", memberId);
  return new Map(((data ?? []) as ProgressRow[]).map((p) => [p.module_id, p]));
}

/** Signed URLs (1 hour) for files in the training bucket. */
export async function signPaths(sb: SB, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await sb.storage.from("training").createSignedUrls(paths, 3600);
  return Object.fromEntries((data ?? []).filter((s) => s.signedUrl && s.path).map((s) => [s.path as string, s.signedUrl as string]));
}

export async function peopleNames(sb: SB, ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean) as string[]));
  if (!unique.length) return {};
  const { data } = await sb.from("profiles").select("id, full_name, username").in("id", unique);
  return Object.fromEntries((data ?? []).map((p) => [p.id as string, (p.full_name as string) || (p.username as string)]));
}


/** Published content without answer keys (null when the member can't see it). */
export async function publishedContent(sb: SB, moduleId: string) {
  const { data } = await sb.rpc("trn_module_content", { mod: moduleId });
  if (!data) return null;
  const d = data as { version_id: string; version: number; published_at: string; content: Content };
  return { ...d, content: { sections: Array.isArray(d.content?.sections) ? d.content.sections : [] } };
}

/** Cache tag on shared module content; publishing any module refreshes it (embeds can point at other modules). */
export const TRN_CONTENT_TAG = "trn-content";

async function sharedContent(moduleId: string, versionId: string) {
  "use cache";
  cacheTag(TRN_CONTENT_TAG);
  cacheLife("days");
  void versionId; // part of the cache key: a new publish is a new entry
  const { data, error } = await createAdminClient().rpc("trn_published_content", { mod: moduleId });
  if (error || !data) return null;
  return data as { version_id: string; version: number; published_at: string; content: Content };
}

/**
 * The learner view of a PUBLISHED module, shared by every learner from the
 * server cache instead of a database call per page view. Only call it after
 * the member's own RLS read of the module returned it with status "published"
 * (the same rule trn_module_content applies). Falls back to the per-member
 * call if migration 0028 isn't run yet.
 */
export async function cachedPublishedContent(sb: SB, m: { id: string; status: string; published_version_id: string | null }) {
  if (m.status === "published" && m.published_version_id) {
    const d = await sharedContent(m.id, m.published_version_id).catch(() => null);
    if (d) return { ...d, content: { sections: Array.isArray(d.content?.sections) ? d.content.sections : [] } };
  }
  return publishedContent(sb, m.id);
}

export interface ClaimRow {
  id: string; member_id: string; module_id: string; block_id: string; status: ClaimState["status"];
  note: string | null; evidence_path: string | null; claimed_at: string;
  decided_by: string | null; decided_at: string | null; decision_note: string | null;
}

/** A learner's quiz results and latest task claims on one module, for the player. */
export async function blockStates(sb: SB, memberId: string, moduleId: string): Promise<BlockStates> {
  const [{ data: atts }, { data: claims }] = await Promise.all([
    sb.from("trn_quiz_attempts").select("block_id, score, passed").eq("member_id", memberId).eq("module_id", moduleId).not("submitted_at", "is", null),
    sb.from("trn_task_claims").select("*").eq("member_id", memberId).eq("module_id", moduleId).order("claimed_at", { ascending: false }),
  ]);
  const quiz: BlockStates["quiz"] = {};
  for (const a of atts ?? []) {
    const q = quiz[a.block_id as string] ?? { passed: false, best: null, tries: 0 };
    q.tries += 1;
    q.passed ||= !!a.passed;
    q.best = Math.max(q.best ?? 0, Number(a.score ?? 0));
    quiz[a.block_id as string] = q;
  }
  const latest = new Map<string, ClaimRow>();
  for (const c of (claims ?? []) as ClaimRow[]) if (!latest.has(c.block_id)) latest.set(c.block_id, c);
  const rows = Array.from(latest.values());
  const [urls, names] = await Promise.all([
    signPaths(sb, rows.map((c) => c.evidence_path).filter(Boolean) as string[]),
    peopleNames(sb, rows.map((c) => c.decided_by)),
  ]);
  const claim: BlockStates["claim"] = {};
  for (const c of rows) {
    claim[c.block_id] = {
      status: c.status, note: c.note, evidenceUrl: c.evidence_path ? urls[c.evidence_path] ?? null : null,
      decidedBy: c.decided_by ? names[c.decided_by] ?? null : null, decidedAt: c.decided_at, decisionNote: c.decision_note,
    };
  }
  return { quiz, claim };
}

/** Fill in embed blocks of a draft (editor) from the source modules' published sections. */
export async function resolveEmbeds(sb: SB, sections: Section[]) {
  await Promise.all(sections.flatMap((s) => s.blocks).map(async (b) => {
    if (b.type !== "embed" || !b.module_id || !b.section_id) return;
    const { data } = await sb.rpc("trn_embed_section", { mod: b.module_id, p_section: b.section_id });
    b.resolved = (data as EmbedResolved | null) ?? null;
  }));
}

/** Badges one member holds, newest first, with the badge details. */
export async function memberBadges(sb: SB, memberIds: string[]): Promise<(MemberBadge & { badge: BadgeRow })[]> {
  if (!memberIds.length) return [];
  const [{ data: held }, { data: badges }] = await Promise.all([
    sb.from("trn_member_badges").select("*").in("member_id", memberIds).order("awarded_at", { ascending: false }),
    sb.from("trn_badges").select("*"),
  ]);
  const byId = new Map(((badges ?? []) as BadgeRow[]).map((b) => [b.id, b]));
  return ((held ?? []) as MemberBadge[]).filter((h) => byId.has(h.badge_id)).map((h) => ({ ...h, badge: byId.get(h.badge_id)! }));
}
