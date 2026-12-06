import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { MODULE_COLS, canSeeOthers, canWrite, type ModuleRow, type ProgressRow, type TrnContext, type TrnPerm } from "@/lib/training";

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

