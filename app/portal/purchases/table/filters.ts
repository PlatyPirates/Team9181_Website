import "server-only";
import type { ListFilter, PurContext } from "@/lib/purchases-server";

export interface TableParams {
  season?: string; status?: string; category?: string; fund?: string; vendor?: string; who?: string; subteam?: string; method?: string; q?: string;
}

/** Turn the Table page's query string into a list filter (shared with the CSV export). */
export function toFilter(ctx: PurContext, sp: TableParams): { filter: ListFilter; season: string; col: string | null } {
  const season = sp.season === "all" ? "" : sp.season && /^\d{4}-\d{2}$/.test(sp.season) ? sp.season : ctx.currentSeason;
  const col = sp.status || null;
  const status =
    col === "to_order" || col === "owed" || col === "gift_check" ? ["approved"]
      : col === "open" ? ["submitted", "approved", "ordered"]
        : col ? [col] : ["submitted", "approved", "ordered", "received", "reimbursed", "gifted", "declined", "cancelled"];
  const UUID = /^[0-9a-f-]{36}$/i;
  return {
    season: season || "all",
    col,
    filter: {
      season: season || undefined,
      status,
      categoryIds: sp.category && UUID.test(sp.category) ? ctx.tree.subtree(sp.category) : undefined,
      fund: sp.fund === "general" ? "general" : sp.fund && UUID.test(sp.fund) ? sp.fund : undefined,
      vendor: sp.vendor && UUID.test(sp.vendor) ? sp.vendor : undefined,
      requester: sp.who && UUID.test(sp.who) ? sp.who : undefined,
      subteam: sp.subteam || undefined,
      q: sp.q?.trim().slice(0, 200) || undefined,
      method: sp.method && UUID.test(sp.method) ? sp.method : undefined,
    },
  };
}
