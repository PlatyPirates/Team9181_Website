"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isPortalTheme } from "./portal-theme";
import { findSeason } from "./portal-seasons";

export async function setPortalTheme(theme: string): Promise<void> {
  if (!isPortalTheme(theme)) return;
  (await cookies()).set("portal-theme", theme, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  // The public site's light/dark choice (site-theme cookie) is separate and
  // left alone here, and the site toggle never writes this cookie either.
  revalidatePath("/portal", "layout");
}

/**
 * Turn a seasonal theme (lib/portal-seasons.ts) on or off for this browser.
 * Saved like the portal theme; it only shows while that season is available.
 */
export async function setPortalSeason(key: string | null): Promise<void> {
  if (key !== null && !findSeason(key)) return;
  (await cookies()).set("portal-season", key ?? "off", {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  revalidatePath("/portal", "layout");
}
