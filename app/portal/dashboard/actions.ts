"use server";
// Who can do what on the dashboards. Everything else goes from the browser straight to Supabase (0097_dashboard.sql).
import { requireMember } from "@/lib/auth";
import { DASH_PERMS } from "@/lib/dashboard";
import { EVT_ROLE_KEYS as ROLE_KEYS } from "@/lib/events";
import { createClient } from "@/utils/supabase/server";

type ActionState = { error?: string; ok?: boolean };
const YMD = /^\d{4}-\d{2}-\d{2}$/, UUID = /^[0-9a-f-]{36}$/i;
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Something went wrong.").replace(/^.*?ERROR:\s*/, "") });
const isPerm = (p: string) => (DASH_PERMS as readonly string[]).includes(p);

async function need() {
  const me = await requireMember("/portal/settings/permissions");
  const sb = await createClient();
  const { data } = await sb.rpc("dash_can", { want: "manage_permissions" });
  if (data !== true) throw new Error("You don't have permission to do that.");
  return { me, sb };
}

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need();
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("dash_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("dash_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need();
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("dash_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("dash_perm_overrides").upsert({ user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(), expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null });
    return error ? { error: error.message } : { ok: true };
  } catch (e) { return err(e); }
}
