"use client";
// Which purchases are open and which are received. Shared by the Orders tab and the Active purchase orders card on Home, so they always agree.
import { sb } from "@/lib/inventory-client";
import type { PurRequest } from "@/lib/purchases";
import { SHIP_COLS, type Shipment } from "@/lib/tracking";

export interface Line { id: string; name: string; part_no: string | null; url: string | null; qty: number; qty_received: number; unit_price: number; condition: string | null; inventory_item_id: string | null; expected_on: string | null }
export interface Req extends Pick<PurRequest, "status" | "pays" | "check_in"> {
  id: string; num: number; title: string; subteam: string | null; needed_by: string | null; expected_on: string | null; vendor_id: string | null;
  est_total: number; approved_total: number | null; actual_total: number | null;
  vendor: { name: string } | null; order: { po_no: string | null; expected_on: string | null; ships: Shipment[] } | null; ships: Shipment[];
  lines: Line[];
}
export type View = "open" | "received" | "all";

const COLS = `id, num, title, status, pays, check_in, subteam, needed_by, expected_on, vendor_id, est_total, approved_total, actual_total, vendor:pur_vendors(name), order:pur_orders(po_no, expected_on, ships:pur_shipments(${SHIP_COLS})), ships:pur_shipments(${SHIP_COLS}), lines:pur_lines(id, name, part_no, url, qty, qty_received, unit_price, condition, inventory_item_id, expected_on)`;
export const DONE = ["received", "reimbursed", "gifted"];

/** Bought by a member and not going through Receiving, so nobody marks its items as arrived. */
export const notChecked = (r: Req) => r.pays === "person" && !r.check_in;
export const left = (l: Line) => Math.max(0, Number(l.qty) - Number(l.qty_received));
/** Open and Received go by item: an order that came in part shows in both, each with its own items.
 *  Purchases that aren't checked in have no arrivals to go by, so they go by whether the money is settled. */
export const linesIn = (r: Req, view: View) => view === "all" ? r.lines
  : notChecked(r) ? (DONE.includes(r.status) === (view === "received") ? r.lines : [])
  : r.lines.filter((l) => (view === "open" ? left(l) > 0 : Number(l.qty_received) > 0));

/** Purchases read straight from Supabase (Purchases RLS decides what each person sees). */
export async function fetchOrders(view: View): Promise<Req[]> {
  const base = (cols = COLS) => sb().from("pur_requests").select(cols).order("num", { ascending: false }).limit(100);
  const queries = view === "all" ? [base().in("status", ["submitted", "approved", "ordered", ...DONE])]
    : view === "open" ? [base().in("status", ["approved", "ordered"]), base().in("status", ["reimbursed", "gifted"]).eq("check_in", true).is("received_at", null)]
    // `got` only keeps orders where something arrived; `lines` still brings every item.
    : [base().in("status", DONE), base(`${COLS}, got:pur_lines!inner(id)`).in("status", ["approved", "ordered"]).gt("got.qty_received", 0)];
  const res = await Promise.all(queries);
  const bad = res.find((r) => r.error);
  if (bad?.error) throw new Error(bad.error.message);
  return (res.flatMap((r) => r.data ?? []) as unknown as Req[]).filter((r) => linesIn(r, view).length > 0).sort((a, b) => b.num - a.num);
}

/** When the first item still to come should arrive: its own date, else the order's or the purchase's. */
export const nextDue = (r: Req) => r.lines.filter((l) => left(l) > 0).map((l) => l.expected_on ?? (r.order && r.pays === "team" ? r.order.expected_on : r.expected_on)).filter((d): d is string => !!d).sort()[0] ?? null;

export const statusText = (r: Req) => {
  const waiting = !notChecked(r) && r.lines.some((l) => left(l) > 0), some = !notChecked(r) && r.lines.some((l) => Number(l.qty_received) > 0);
  return `${r.status === "reimbursed" ? "paid back" : r.status}${waiting && some ? " · part received" : waiting && DONE.includes(r.status) ? " · not received yet" : ""}`;
};
