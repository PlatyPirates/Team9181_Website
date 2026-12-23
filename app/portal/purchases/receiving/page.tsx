import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { canOpenInventory, loadLines, loadLinkedParts, loadOrders, loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { CHECK_IN_STATUSES, ref, shortDate, todayCT } from "@/lib/purchases";
import { ActButton, LinePart, ReceiveRow } from "../_components/client";
import { receiveAll, setCheckIn } from "../actions";
import { Empty, PageHead, PurNav, faint, linkCls, muted, panel } from "../_components/ui";

export const metadata: Metadata = { title: "Receiving · Purchases" };

export default async function Receiving() {
  const ctx = await requirePur("/portal/purchases/receiving", "receive");
  const sb = await createClient();
  const [ordered, bought, waiting, inventory] = await Promise.all([
    loadRequests(sb, ctx.me, { status: ["ordered"] }),
    loadRequests(sb, ctx.me, { status: CHECK_IN_STATUSES, toCheckIn: true }),
    waitingCounts(), canOpenInventory(sb),
  ]);
  const rows = [...ordered, ...bought];
  const [names, lines, orders] = await Promise.all([
    peopleNames(sb, rows.map((r) => r.requested_by)), loadLines(sb, rows.map((r) => r.id)), loadOrders(sb, rows.map((r) => r.order_id)),
  ]);
  const linkedParts = await loadLinkedParts(sb, lines);
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const today = todayCT();
  const sorted = [...rows].sort((a, b) => {
    const ea = (a.order_id && orders.get(a.order_id)?.expected_on) || "9999", eb = (b.order_id && orders.get(b.order_id)?.expected_on) || "9999";
    return ea.localeCompare(eb);
  });

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Receiving" title="Receiving">
        Box showed up? Check each item in. If something&apos;s damaged or wrong, say so and whoever ordered it gets a heads-up.
      </PageHead>
      <PurNav active="receiving" can={ctx.can} waiting={waiting} />
      {sorted.length ? (
        <ul className="mt-6 grid gap-4">
          {sorted.map((r) => {
            const o = r.order_id ? orders.get(r.order_id) : null;
            const late = o?.expected_on && o.expected_on < today;
            return (
              <li key={r.id} className={panel}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>{" "}
                    <Link href={`/portal/purchases/${r.id}`} className={`font-semibold ${linkCls}`}>{r.title}</Link>
                    <span className={`text-sm ${muted}`}> · {r.vendor_id ? vendorName.get(r.vendor_id) : ""} · for {names[r.requested_by ?? ""]}</span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    {r.pays === "person" && <ActButton action={setCheckIn.bind(null, r.id, false)} label="No need to check in" confirm="Yes, take it off this list" />}
                    <ActButton action={receiveAll.bind(null, r.id)} label="Everything arrived" />
                  </span>
                </div>
                <p className={`mt-1 text-xs ${late ? "font-semibold text-[color:var(--p-error-text)]" : muted}`}>
                  {o ? <>Ordered {shortDate(o.placed_on)}{o.order_no ? ` · #${o.order_no}` : ""}{o.expected_on ? ` · expected ${shortDate(o.expected_on)}` : ""}</>
                    : r.pays === "person" ? <>{r.gift ? "A gift from" : "Bought by"} {names[r.requested_by ?? ""] ?? "a member"}{r.purchased_on ? ` on ${shortDate(r.purchased_on)}` : ""}</> : null}
                  {o?.tracking_url && <> · <a href={o.tracking_url} target="_blank" rel="noreferrer" className={linkCls}>tracking</a></>}
                </p>
                <ul className="mt-3 grid gap-2 text-sm">
                  {lines.filter((l) => l.request_id === r.id).map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--p-border)] pt-2">
                      <span>{l.qty} × {l.name}{l.part_no ? <span className={`ml-1 font-mono text-xs ${faint}`}>{l.part_no}</span> : null}
                        {l.qty_received > 0 && <span className={`ml-2 text-xs ${muted}`}>{l.qty_received} in{l.condition && l.condition !== "good" ? ` · ${l.condition}` : ""}</span>}
                        <LinePart line={l} part={l.inventory_item_id ? linkedParts[l.inventory_item_id] ?? null : null} canLink={inventory} /></span>
                      <ReceiveRow line={l} canReceive />
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : <div className="mt-6"><Empty>Nothing on the way.</Empty></div>}
    </main>
  );
}
