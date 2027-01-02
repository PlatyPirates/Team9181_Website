import "server-only";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import type { AvatarConfig } from "@/lib/profile";
import type { MeetingWindow } from "@/lib/attendance";
import { getSettings } from "@/lib/attendance-server";

export async function loadHere(path: string) {
  const me = await requireMember(path);
  const sb = await createClient();
  const [{ data: prof }, { data: open }, { data: win }, settings] = await Promise.all([
    sb.from("profiles").select("preferred_name, avatar_config").eq("id", me.id).maybeSingle(),
    sb.from("att_sessions").select("started_at, kind").eq("member_id", me.id).is("ended_at", null).maybeSingle(),
    sb.rpc("att_my_window"),
    getSettings(sb),
  ]);
  return {
    me: { id: me.id, name: (prof?.preferred_name as string) || me.full_name || me.username, avatar: (prof?.avatar_config as AvatarConfig | null) ?? null },
    open: (open as { started_at: string; kind: "meeting" | "tracked" } | null) ?? null,
    meeting: (win as MeetingWindow | null) ?? null,
    photoMode: settings.track_photo,
    fmt: settings.hours_format,
    auto: settings.auto_scan,
    celebrate: settings.celebrate,
  };
}
