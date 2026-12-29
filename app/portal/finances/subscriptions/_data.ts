import "server-only";
import type { SB, FinContext } from "@/lib/finance-server";
import { daysBetween, todayCT } from "@/lib/funding";
import { SUB_COLS, readSub, type Subscription } from "@/lib/subscriptions";

export type Opt = { id: string; label: string; depth?: number };

export async function loadSubs(sb: SB): Promise<Subscription[]> {
  const { data, error } = await sb.from("fin_subscriptions").select(SUB_COLS).order("next_due", { ascending: true, nullsFirst: false }).order("name");
  if (error) return []; // 0039 not run yet
  return ((data ?? []) as Subscription[]).map(readSub);
}

/** Count for the tab / tile badge: active ones inside their reminder window, due, or lapsed (not auto-renewing), or with a price to confirm. */
export async function subsNeedingAttention(ctx: FinContext, sb: SB): Promise<number> {
  if (!ctx.can("manage_subscriptions")) return 0;
  const { data, error } = await sb.from("fin_subscriptions").select("next_due, remind_days, auto_renew, price_ask").eq("status", "active");
  if (error) return 0;
  const today = todayCT();
  return (data ?? []).filter((s) => {
    if (s.price_ask != null) return true;
    if (!s.next_due) return false;
    const d = daysBetween(today, s.next_due as string);
    return d <= Number(s.remind_days) && (d >= 0 || !s.auto_renew);
  }).length;
}

/** Select options for the add/edit form. */
export async function subFormOptions(ctx: FinContext, sb: SB) {
  const [{ data: vendors }, { data: methods }, { data: members }] = await Promise.all([
    sb.from("pur_vendors").select("id, name, archived_at").order("name"),
    sb.from("pur_methods").select("id, name, archived_at").order("sort"),
    sb.from("profiles").select("id, full_name, username").eq("status", "active").order("full_name"),
  ]);
  return {
    vendors: ((vendors ?? []) as { id: string; name: string; archived_at: string | null }[]).map((v) => ({ id: v.id, label: v.name, archived: !!v.archived_at })),
    methods: ((methods ?? []) as { id: string; name: string; archived_at: string | null }[]).map((m) => ({ id: m.id, label: m.name, archived: !!m.archived_at })),
    members: ((members ?? []) as { id: string; full_name: string; username: string }[]).map((m) => ({ id: m.id, label: m.full_name || m.username })),
    categories: ctx.tree.options("out") as Opt[],
    funds: ctx.funds.filter((f) => !f.archived_at).map((f) => ({ id: f.id, label: `${f.name} (${f.season.replace("-", "–")})` })),
  };
}
export type SubFormOptions = Awaited<ReturnType<typeof subFormOptions>>;
