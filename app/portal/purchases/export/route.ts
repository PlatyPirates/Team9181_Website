import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { getPurContext, loadOrders, loadRequests, peopleNames } from "@/lib/purchases-server";
import { COLUMN, columnOf, ref } from "@/lib/purchases";
import { toFilter, type TableParams } from "../table/filters";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response("Sign in first.", { status: 401 });
  const ctx = await getPurContext(me);
  if (!ctx.can("export")) return new Response("You don't have the Export permission.", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams) as TableParams;
  const { filter, col, season } = toFilter(ctx, sp);
  const sb = await createClient();
  const rows = (await loadRequests(sb, me, filter)).filter((r) => (col === "to_order" || col === "owed" || col === "gift_check" ? columnOf(r) === col : true));
  const [names, orders] = await Promise.all([peopleNames(sb, rows.map((r) => r.requested_by)), loadOrders(sb, rows.map((r) => r.order_id))]);
  const vendor = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const fund = new Map(ctx.funds.map((f) => [f.id, f.name]));
  const method = new Map(ctx.methods.map((m) => [m.id, m.name]));
  const head = ["Ref", "Title", "Status", "Season", "Vendor", "Category", "Fund", "Sub-team", "Requested by", "Priority", "Needed by",
    "Who pays", "Estimate", "Approved", "Actual", "Order #", "PO #", "Invoice #", "Ordered on", "Paid with", "Submitted", "Approved at", "Received at"];
  const lines = rows.map((r) => {
    const o = r.order_id ? orders.get(r.order_id) : null;
    return [ref(r.num), r.title, COLUMN[columnOf(r)]?.label ?? r.status, r.season, r.vendor_id ? vendor.get(r.vendor_id) : "",
      ctx.tree.label(r.category_id, true), r.fund_id ? fund.get(r.fund_id) : "General", r.subteam, names[r.requested_by ?? ""] ?? "",
      r.priority, r.needed_by, r.gift ? "Gift to the team" : r.pays === "person" ? "Out of pocket" : "Team", r.est_total, r.approved_total, r.actual_total,
      o?.order_no, o?.po_no, r.invoice_no, o?.placed_on, o?.method_id ? method.get(o.method_id) : "", r.submitted_at, r.approved_at, r.received_at,
    ].map(cell).join(",");
  });
  const body = [head.join(","), ...lines].join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="purchases-${season}.csv"`,
    },
  });
}
