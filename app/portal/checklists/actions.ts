"use server";
// Permissions, and deleting photos (the website holds the key for that). Everything else in
// Checklists talks to Supabase from the browser.
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { EVT_ROLE_KEYS as ROLE_KEYS } from "@/lib/events";
import { dropAppFile } from "@/lib/app-files";
import { CHK_PERMS } from "@/lib/checklists";

export type ActionState = { error?: string; ok?: boolean };
const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const isPerm = (p: string) => (CHK_PERMS as readonly string[]).includes(p);
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });

async function need() {
  const me = await requireMember("/portal/checklists/admin/access");
  const sb = await createClient();
  const { data } = await sb.rpc("chk_can", { want: "manage_permissions" });
  if (!data) throw new Error("You don't have permission to do that.");
  return { me, sb };
}

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("chk_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("chk_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("chk_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("chk_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}

// The database checks who may remove what, as the signed-in member, and answers with the photos' paths.
export async function deleteList(id: string): Promise<ActionState> {
  try {
    if (!UUID.test(id)) return { error: "Unknown list." };
    await requireMember("/portal/checklists");
    const { data, error } = await (await createClient()).rpc("chk_delete_list", { p_list: id });
    if (error) return { error: error.message };
    for (const p of (data as string[] | null) ?? []) await dropAppFile("checklists", p);
    return { ok: true };
  } catch (e) { return err(e); }
}

export async function removePhoto(id: string): Promise<ActionState> {
  try {
    if (!UUID.test(id)) return { error: "Unknown photo." };
    await requireMember("/portal/checklists");
    const { data, error } = await (await createClient()).rpc("chk_remove_photo", { p_photo: id });
    if (error) return { error: error.message };
    if (data) await dropAppFile("checklists", data as string);
    return { ok: true };
  } catch (e) { return err(e); }
}
