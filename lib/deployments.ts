// Deployment history (migration 0046). The Docker build puts its version in APP_TAG,
// APP_TITLE_B64 and APP_BUILT_AT; on start-up the server reports it once to Supabase.
// Does nothing on Vercel or a local copy, where APP_TAG isn't set.

export const currentTag = () => process.env.APP_TAG || null;
export const currentEnv = () => (process.env.VERCEL_ENV === "production" ? "live" : "preview");

export async function recordDeployment() {
  const tag = currentTag();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!tag || !url || !key) return;
  const body = JSON.stringify({
    p_env: currentEnv(),
    p_tag: tag,
    p_title: Buffer.from(process.env.APP_TITLE_B64 || "", "base64").toString("utf8") || null,
    p_built_at: process.env.APP_BUILT_AT || null,
  });
  // The network may not be up yet right after a NAS restart.
  for (const wait of [0, 10_000, 60_000, 300_000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait).unref?.());
    const res = await fetch(`${url}/rest/v1/rpc/record_site_deployment`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body,
      cache: "no-store",
    }).catch(() => null);
    if (res?.ok) return;
    if (res && res.status < 500) {
      console.warn(`Deployment not recorded (${res.status}). Has migration 0046 been run?`);
      return;
    }
  }
}
