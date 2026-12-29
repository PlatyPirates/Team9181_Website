import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";

export const REPORTS_TAG = "report-switch";
const fresh: typeof fetch = (url, o) => fetch(url, { ...o, cache: "no-store" });

/** May people who aren't signed in send reports? Kept, and refreshed when a Lead changes it, so public pages stay static. */
export async function publicReports(): Promise<boolean> {
  "use cache";
  cacheTag(REPORTS_TAG);
  cacheLife("hours");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return false;
  try {
    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fresh } });
    const { data } = await sb.from("rep_settings").select("public_on").maybeSingle();
    return data?.public_on === true;
  } catch {
    return false;
  }
}
