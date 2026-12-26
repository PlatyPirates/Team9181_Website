import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { decrypt } from "./crypto";

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.team9181.org").replace(/\/$/, "");
}

/** Someone's private calendar link, or null if they haven't made one. */
export async function feedUrlFor(memberId: string): Promise<string | null> {
  try {
    const { data } = await createAdminClient().from("calendar_feed_tokens").select("token_enc").eq("user_id", memberId).maybeSingle();
    const token = data ? decrypt(data.token_enc as string) : null;
    return token ? `${siteUrl()}/api/calendar/ics/${token}.ics` : null;
  } catch {
    return null;
  }
}
