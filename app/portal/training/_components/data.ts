import "server-only";
import { signPaths, type SB } from "@/lib/training-server";
import type { ModuleRow } from "@/lib/training";

/** Signed cover URLs, keyed by module id. */
export async function coverUrls(sb: SB, mods: ModuleRow[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const paths: string[] = [];
  for (const m of mods) {
    if (m.cover?.kind === "url") out[m.id] = m.cover.url;
    else if (m.cover?.kind === "upload") paths.push(m.cover.path);
  }
  const signed = await signPaths(sb, paths);
  for (const m of mods) if (m.cover?.kind === "upload" && signed[m.cover.path]) out[m.id] = signed[m.cover.path]!;
  return out;
}

/** Number of sections in each module's published version (from trn_modules.section_ids). */
export function sectionCounts(mods: ModuleRow[]): Record<string, number> {
  return Object.fromEntries(mods.map((m) => [m.id, m.section_ids?.length ?? 0]));
}
