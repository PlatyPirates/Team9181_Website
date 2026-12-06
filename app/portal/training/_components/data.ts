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

/** Number of sections in each module's published version. */
export async function sectionCounts(sb: SB, mods: ModuleRow[]): Promise<Record<string, number>> {
  const ids = mods.map((m) => m.published_version_id).filter(Boolean) as string[];
  if (!ids.length) return {};
  const { data } = await sb.from("trn_module_versions").select("id, module_id, sections:content->sections").in("id", ids);
  return Object.fromEntries((data ?? []).map((v) => [v.module_id as string, Array.isArray(v.sections) ? v.sections.length : 0]));
}
