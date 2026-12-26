import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { SCOUT_ICON_TAG, type IconFile, type ScoutIcon } from "@/lib/scouting-icon";

const anon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

/** The icon a Lead picked, or null for the standard one (also when migration 0076 isn't run yet). */
export async function getScoutIcon(): Promise<ScoutIcon | null> {
  "use cache";
  cacheTag(SCOUT_ICON_TAG);
  cacheLife("hours");
  try {
    const { data, error } = await anon().rpc("sct_icon_now");
    return error ? null : (data as ScoutIcon | null);
  } catch { return null; }
}

export async function readIconFile(name: IconFile): Promise<Uint8Array<ArrayBuffer> | null> {
  const { data, error } = await anon().rpc("sct_icon_file", { p_name: name });
  return error || typeof data !== "string" ? null : Uint8Array.from(Buffer.from(data, "base64"));
}
