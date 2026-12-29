import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { canOpenInventory, loadLines, loadLinkedParts, loadOrders, loadRequests, loadShipments, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { CHECK_IN_STATUSES, nextArrival, ref, shortDate, todayCT, wholeArrival, type PurRequest } from "@/lib/purchases";
import { ActButton, ArrivalDates, LinePart, ReceiveRow } from "../_components/client";
import { TrackLinks } from "../_components/Tracking";
import { receiveAll, setCheckIn } from "../actions";
import { Empty, PageHead, PurNav, faint, linkCls, muted, panel, sectionTitle } from "../_components/ui";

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
  const [names, lines, orders, ships] = await Promise.all([
    peopleNames(sb, rows.map((r) => r.requested_by)), loadLines(sb, rows.map((r) => r.id)), loadOrders(sb, rows.map((r) => r.order_id)),
    loadShipments(sb, rows.map((r) => r.order_id), rows.flatMap((r) => [r.id, r.split_from])),
  ]);
  const linkedParts = await loadLinkedParts(sb, lines);
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const today = todayCT();
  const whole = (r: PurRequest) => wholeArrival(r, r.order_id ? orders.get(r.order_id) : null);
  const next = new Map(rows.map((r) => [r.id, nextArrival(lines.filter((l) => l.request_id === r.id), whole(r))]));
  const sorted = [...rows].sort((a, b) => (next.get(a.id) ?? "9999").localeCompare(next.get(b.id) ?? "9999"));
  const soon = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 864e5).toISOString().slice(0, 10);
  const groupOf = (d: string | null | undefined) => (!d ? "No date yet" : d < today ? "Late" : d === today ? "Today" : d <= soon ? "Next 7 days" : "Later");
  const groups = ["Late", "Today", "Next 7 days", "Later", "No date yet"].map((title) => ({ title, list: sorted.filter((r) => groupOf(next.get(r.id)) === title) })).filter((g) => g.list.length);

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Receiving" title="Receiving">
        Box showed up? Check each item in. If something&apos;s damaged or wrong, say so and whoever ordered it gets a heads-up.
      </PageHead>
      <PurNav active="receiving" can={ctx.can} waiting={waiting} />
      {groups.length ? groups.map((g) => (
        <section key={g.title} className="mt-6">
        <h2 className={`${sectionTitle} ${g.title === "Late" ? "!text-[color:var(--p-error-text)]" : ""}`}>{g.title}</h2>
        <ul className="mt-2 grid gap-4">
          {g.list.map((r) => {
            const o = r.order_id && r.pays === "team" ? orders.get(r.order_id) : null;
            const all = whole(r), late = g.title === "Late";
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
                  {o ? <>Ordered {shortDate(o.placed_on)}{o.order_no ? ` · #${o.order_no}` : ""}</>
                    : r.pays === "person" ? <>{r.gift ? "A gift from" : "Bought by"} {names[r.requested_by ?? ""] ?? "a member"}{r.purchased_on ? ` on ${shortDate(r.purchased_on)}` : ""}</> : null}
                  {all && ` · expected ${shortDate(all)}`}
                  <TrackLinks ships={ships.filter((s) => (s.order_id ? s.order_id === r.order_id : s.request_id === r.id || s.request_id === r.split_from))} />
                </p>
                <ul className="mt-3 grid gap-2 text-sm">
                  {lines.filter((l) => l.request_id === r.id).map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--p-border)] pt-2">
                      <span>{l.qty} × {l.name}{l.part_no ? <span className={`ml-1 font-mono text-xs ${faint}`}>{l.part_no}</span> : null}
                        {l.qty_received > 0 && <span className={`ml-2 text-xs ${muted}`}>{l.qty_received} in{l.condition && l.condition !== "good" ? ` · ${l.condition}` : ""}</span>}
                        {l.expected_on && l.qty_received < l.qty && <span className={`ml-2 text-xs ${l.expected_on < today ? "font-semibold text-[color:var(--p-error-text)]" : muted}`}>expected {shortDate(l.expected_on)}</span>}
                        <LinePart line={l} part={l.inventory_item_id ? linkedParts[l.inventory_item_id] ?? null : null} canLink={inventory} /></span>
                      <ReceiveRow line={l} canReceive />
                    </li>
                  ))}
                </ul>
                <ArrivalDates id={r.id} lines={lines.filter((l) => l.request_id === r.id)} whole={all} orderWide={!!o && rows.some((x) => x.id !== r.id && x.order_id === r.order_id && x.pays === "team")} />
              </li>
            );
          })}
        </ul>
        </section>
      )) : <div className="mt-6"><Empty>Nothing on the way.</Empty></div>}
    </main>
  );
}
