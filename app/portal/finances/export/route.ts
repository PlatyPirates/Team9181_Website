import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { getFinContext } from "@/lib/finance-server";
import { csvCell, type ExpenseRow, type IncomeRow } from "@/lib/finance";

export async function GET(req: NextRequest) {
  const me = await getMember();
  if (!me || me.status !== "active") return new NextResponse("Sign in first.", { status: 401 });
  const ctx = await getFinContext(me);
  if (!ctx.can("export")) return new NextResponse("You don't have the Export permission.", { status: 403 });
  const season = req.nextUrl.searchParams.get("season") ?? ctx.currentSeason;
  const sb = await createClient();
  let eq = sb.from("fin_expenses").select("*").order("spent_on");
  let iq = sb.from("fin_income").select("*").order("received_on");
  if (season !== "all") { eq = eq.eq("season", season); iq = iq.eq("season", season); }
  const [{ data: e }, { data: i }, { data: a }] = await Promise.all([
    eq, iq, season !== "all" ? sb.rpc("fin_award_rows", { p_season: season }) : Promise.resolve({ data: [] }),
  ]);
  const fund = (id: string | null) => (id ? ctx.funds.find((f) => f.id === id)?.name ?? "" : "General");
  const lines = [
    ["Date", "Season", "Type", "Description", "Vendor / from", "Category", "Fund", "Amount", "Status"].join(","),
    ...((e ?? []) as ExpenseRow[]).map((r) => [r.spent_on, r.season, "Expense", r.description, r.vendor, ctx.tree.label(r.category_id, true), fund(r.fund_id), -Number(r.amount), r.status].map(csvCell).join(",")),
    ...((i ?? []) as IncomeRow[]).map((r) => [r.received_on, r.season, "Income", r.description, r.source_name, ctx.tree.label(r.category_id, true), fund(r.fund_id), Number(r.amount), "received"].map(csvCell).join(",")),
    ...((a ?? []) as { season: string; kind: string; title: string; funder: string; cash: number | null; received_on: string | null; fund_id: string | null }[])
      .filter((r) => r.cash)
      .map((r) => [r.received_on ?? "", r.season, r.kind === "grant" ? "Grant" : r.kind === "sponsorship" ? "Sponsorship" : "Matching gift", r.title, r.funder, "", fund(r.fund_id), Number(r.cash), r.received_on ? "received" : "promised"].map(csvCell).join(",")),
  ];
  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="team9181-ledger-${season}.csv"`,
    },
  });
}
