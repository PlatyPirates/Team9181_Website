import { createClient } from "@/utils/supabase/server";
import { getMember } from "@/lib/auth";
import { getPurContext } from "@/lib/purchases-server";
import { ref, type PricePoint } from "@/lib/purchases";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Every past price matching ?q= (part number or item name), as CSV.
export async function GET(req: Request) {
  const me = await getMember();
  if (!me || me.status !== "active") return new Response("Sign in first.", { status: 401 });
  if (!(await getPurContext(me)).can("open_app")) return new Response("You don't have access to Purchases.", { status: 403 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  if (!q) return new Response("Search for a part or item first.", { status: 400 });
  const sb = await createClient();
  const { data } = await sb.rpc("pur_price_lookup", { p_part: q, p_name: q, p_exclude: null, p_limit: 200 });
  const head = ["Date", "Item", "Part #", "Vendor", "Each", "Qty", "Purchase", "Bought or quote", "Match"];
  const rows = ((data ?? []) as PricePoint[]).map((p) => [
    p.bought_on, p.item, p.part_no, p.vendor_name, p.unit_price, p.qty, ref(p.num), p.kind === "quote" ? "Quote" : "Bought",
    p.match === "part" ? "Same part #" : "Similar name",
  ].map(cell).join(","));
  const slug = q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "prices";
  return new Response([head.join(","), ...rows].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="prices-${slug}.csv"` },
  });
}
