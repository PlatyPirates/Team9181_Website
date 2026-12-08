import "server-only";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import type { AvatarConfig } from "@/lib/profile";

export async function loadHere(path: string) {
  const me = await requireMember(path);
  const sb = await createClient();
  const [{ data: prof }, { data: open }] = await Promise.all([
    sb.from("profiles").select("preferred_name, avatar_config").eq("id", me.id).maybeSingle(),
    sb.from("att_sessions").select("started_at").eq("member_id", me.id).is("ended_at", null).maybeSingle(),
  ]);
  return {
    me: { id: me.id, name: (prof?.preferred_name as string) || me.full_name || me.username, avatar: (prof?.avatar_config as AvatarConfig | null) ?? null },
    open: (open as { started_at: string } | null) ?? null,
  };
}
