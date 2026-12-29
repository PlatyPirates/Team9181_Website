import "server-only";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { appIconUrl, SITE_ICON_TAG, tabIcons, type IconApp, type IconFile, type SiteIcons } from "@/lib/site-icon";

// Next must not keep its own copy of the answer, or a save could show the icon from before it.
const fresh: typeof fetch = (url, o) => fetch(url, { ...o, cache: "no-store" });
const anon = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fresh } });

/** The icons Leads picked; an app that isn't in it has its standard one. Kept for a day and refreshed on save, so public pages stay static. */
export async function getSiteIcons(): Promise<SiteIcons> {
  "use cache";
  cacheTag(SITE_ICON_TAG);
  try {
    const { data, error } = await anon().rpc("app_icons_now");
    if (!error) { cacheLife("days"); return (data as SiteIcons | null) ?? {}; }
    if (error.code === "PGRST202") { cacheLife("days"); return {}; } // 0101 isn't run yet; saving refreshes this
  } catch { /* the network, or no database set up */ }
  cacheLife("hours");
  return {};
}

export async function readSiteIconFile(app: IconApp, name: IconFile): Promise<Uint8Array<ArrayBuffer> | null> {
  const { data, error } = await anon().rpc("app_icon_file", { p_app: app, p_name: name });
  return error || typeof data !== "string" ? null : Uint8Array.from(Buffer.from(data, "base64"));
}

type Installable = Exclude<IconApp, "tab">;

/** The icon links for a page that installs as `app`. */
export async function iconLinks(app: Installable): Promise<Metadata["icons"]> {
  const icons = await getSiteIcons();
  return { icon: tabIcons(icons), apple: { url: appIconUrl(app, icons, "icon-180"), sizes: "180x180", type: "image/png" } };
}

/** A page that's an app of its own, for a tablet or TV: its icon, its name, and the file that makes it installable. */
export async function screenMetadata(app: Installable, path: string, title: string): Promise<Metadata> {
  return { manifest: `${path}/app.webmanifest`, appleWebApp: { title, statusBarStyle: "black" }, icons: await iconLinks(app) };
}

/** What Android and Chrome read to install an app. */
export async function appManifest(app: Installable, a: { id: string; name: string; short_name: string; description: string; scope?: string; /** Where it opens, when that isn't its id. */ start_url?: string; display?: "standalone" | "fullscreen" }): Promise<Response> {
  const icons = await getSiteIcons();
  const icon = (f: "icon-192" | "icon-512" | "maskable-512", sizes: string, purpose?: string) => ({ src: appIconUrl(app, icons, f), sizes, type: "image/png", ...(purpose && { purpose }) });
  const body = {
    scope: "/", display: "standalone", ...a, start_url: a.start_url ?? a.id,
    background_color: icons[app]?.background ?? "#f1e6cf", theme_color: "#3f0f1a",
    icons: [icon("icon-192", "192x192"), icon("icon-512", "512x512"), icon("maskable-512", "512x512", "maskable")],
  };
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=0, must-revalidate" } });
}
