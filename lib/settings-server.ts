import "server-only";
import { cache } from "react";
import { createClient } from "@/utils/supabase/server";
import { requireMember, type Member } from "@/lib/auth";
import { appsFor } from "@/lib/app-access";
import type { Access } from "@/lib/settings";

/** What this person can open and change. One database call for every app (settings_scope, 0085). */
export const getAccess = cache(async (me: Member): Promise<Access & { missing: boolean }> => {
  const sb = await createClient();
  const [apps, { data, error }] = await Promise.all([appsFor(me), sb.rpc("settings_scope")]);
  if (error) console.error("[settings] scope failed", error.message);
  return { lead: me.role === "lead", open: apps.map((a) => a.key), scope: (data ?? {}) as Access["scope"], missing: !!error };
});

export async function requireSettings(path: string) {
  const me = await requireMember(path);
  return { me, access: await getAccess(me) };
}
