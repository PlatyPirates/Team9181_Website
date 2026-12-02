import "server-only";
import type { SB } from "@/lib/finance-server";
import { loadAccounts, type FinContext } from "@/lib/finance-server";

/** Select options shared by the entry forms. Funds: this season's and last season's restricted funds that aren't archived. */
export async function formOptions(ctx: FinContext, sb: SB, opts: { members?: boolean } = {}) {
  const [accounts, members] = await Promise.all([
    ctx.can("view_detail") || ctx.can("record") ? loadAccounts(sb) : Promise.resolve([]),
    opts.members ? sb.from("profiles").select("id, full_name, username").eq("status", "active").order("full_name") : Promise.resolve({ data: [] }),
  ]);
  return {
    out: ctx.tree.options("out"),
    inc: ctx.tree.options("in", { manualOnly: true }),
    funds: ctx.funds.filter((f) => !f.archived_at).map((f) => ({ id: f.id, label: `${f.name} (${f.season.replace("-", "–")})` })),
    accounts: accounts.filter((a) => !a.archived_at).map((a) => ({ id: a.id, label: a.name })),
    members: ((members.data ?? []) as { id: string; full_name: string; username: string }[]).map((m) => ({ id: m.id, label: m.full_name || m.username })),
  };
}
