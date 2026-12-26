"use server";
// Permissions, and deleting files (the website holds the key for that). Everything else in Tasks
// talks to Supabase from the browser.
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { createAdminClient } from "@/utils/supabase/admin";
import { EVT_ROLE_KEYS as ROLE_KEYS } from "@/lib/events";
import { remove } from "@/lib/files";
import { TSK_PERMS } from "@/lib/tasks";

export type ActionState = { error?: string; ok?: boolean };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const isPerm = (p: string) => (TSK_PERMS as readonly string[]).includes(p);
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });

async function need() {
  const me = await requireMember("/portal/tasks/admin/access");
  const sb = await createClient();
  const { data } = await sb.rpc("tsk_can", { want: "manage_permissions" });
  if (!data) throw new Error("You don't have permission to do that.");
  return { me, sb };
}

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("tsk_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("tsk_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("tsk_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("tsk_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return err(e);
  }
}

// The database checks who may remove what, as the signed-in member, and answers with the files' paths.
async function dropFiles(paths: string[]) {
  const { error } = await remove(createAdminClient(), "tasks", paths);
  if (error) console.error("[tasks] file delete failed", error.message);
}

export async function removeFile(id: string): Promise<ActionState> {
  try {
    if (!UUID.test(id)) return { error: "Unknown file." };
    await requireMember("/portal/tasks");
    const { data, error } = await (await createClient()).rpc("tsk_detach", { p_file: id });
    if (error) return { error: error.message };
    if (data) await dropFiles([data as string]);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteBoards(ids: string[], keepRecord: boolean): Promise<ActionState> {
  try {
    if (!ids.length || ids.length > 500 || !ids.every((id) => UUID.test(id))) return { error: "Unknown board." };
    await requireMember("/portal/tasks");
    const { data, error } = await (await createClient()).rpc("tsk_delete_boards", { p_boards: ids, p_history: keepRecord });
    if (error) return { error: error.message };
    await dropFiles((data as string[] | null) ?? []);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Erases things from a board's Deleted list before their 30 days are up. The database lets only Leads do it. */
export async function eraseTrash(ids: string[]): Promise<ActionState> {
  try {
    if (!ids.length || ids.length > 1000 || !ids.every((id) => UUID.test(id))) return { error: "Unknown item." };
    await requireMember("/portal/tasks");
    const { data, error } = await (await createClient()).rpc("tsk_trash_erase", { p_ids: ids });
    if (error) return { error: error.message };
    await dropFiles((data as string[] | null) ?? []);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteTask(id: string): Promise<ActionState> {
  try {
    if (!UUID.test(id)) return { error: "Unknown task." };
    await requireMember("/portal/tasks");
    const { data, error } = await (await createClient()).rpc("tsk_delete", { p_task: id });
    if (error) return { error: error.message };
    await dropFiles((data as string[] | null) ?? []);
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
