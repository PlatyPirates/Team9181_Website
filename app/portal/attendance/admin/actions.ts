"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getAttContext } from "@/lib/attendance-server";
import { ATT_PERMS, type AttPerm } from "@/lib/attendance";
import { ROLE_KEYS } from "@/lib/funding";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const isPerm = (p: string): p is AttPerm => (ATT_PERMS as readonly string[]).includes(p);

async function need() {
  const me = await requireMember("/portal/attendance/admin");
  const ctx = await getAttContext(me);
  if (!ctx.can("manage_permissions")) throw new Error("You don't have permission to do that.");
  return { me, sb: await createClient() };
}
const refresh = () => { revalidatePath("/portal/attendance", "layout"); revalidatePath("/portal", "layout"); };
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("att_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("att_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("att_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("att_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
