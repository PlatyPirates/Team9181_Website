import { getMember } from "@/lib/auth";
import { getFundingContext, loadList } from "@/lib/funding-server";
import { KIND_LABEL, seasonLabel } from "@/lib/funding";

// CSV of the opportunities list (respects the same visibility and amount rules as the page).
export async function GET(req: Request) {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response("Sign in first.", { status: 401 });
  const ctx = await getFundingContext(me);
  if (!ctx.can("export") || !ctx.can("view")) return new Response("You don't have permission to export.", { status: 403 });
  const season = new URL(req.url).searchParams.get("season") ?? ctx.currentSeason;
  const items = await loadList(ctx, { season: /^\d{4}-\d{2}$/.test(season) || season === "all" ? season : ctx.currentSeason });
  const amounts = ctx.can("view_amounts");
  const head = ["Funder", "Title", "Kind", "Season", "Status", "Next due", "Progress %", "Assigned", "Recurring", "Priority", "Categories",
    ...(amounts ? ["Asked", "Awarded", "In-kind value"] : []), "Decision", "Funds received"];
  const rows = items.map((i) => [
    i.funder.name, i.title, KIND_LABEL[i.kind], seasonLabel(i.season), i.statusLabel, i.next?.date ?? "", String(i.progress.pct),
    i.assignees.map((a) => a.name).join("; "), i.recurring ? "yes" : "no", i.priority, i.categories.join("; "),
    ...(amounts ? [num(i.asked), num(i.awarded), num(i.inkindValue)] : []), i.decision ?? "", i.fundsReceived ?? "",
  ]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="grants-sponsors-${season}.csv"`,
      "cache-control": "no-store",
    },
  });
}

const num = (n: number | null) => (n == null ? "" : String(n));
function cell(v: string): string {
  // Quote everything; neutralize spreadsheet formulas.
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}
