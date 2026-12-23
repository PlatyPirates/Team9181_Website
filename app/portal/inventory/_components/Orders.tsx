"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { money, partHref, qty, shortDate } from "@/lib/inventory";
import { sb } from "@/lib/inventory-client";
import { LinkSheet } from "./LinkSheet";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, btnCta, btnSmall, card, muted } from "./ui";

interface Line { id: string; name: string; part_no: string | null; qty: number; qty_received: number; unit_price: number; condition: string | null; inventory_item_id: string | null; expected_on: string | null }
interface Req {
  id: string; num: number; title: string; status: string; pays: string; check_in: boolean; subteam: string | null; needed_by: string | null; expected_on: string | null;
  est_total: number; approved_total: number | null; actual_total: number | null;
  vendor: { name: string } | null; order: { po_no: string | null; expected_on: string | null; tracking_url: string | null } | null;
  lines: Line[];
}
const VIEWS = { open: ["approved", "ordered"], received: ["received", "reimbursed", "gifted"], all: ["submitted", "approved", "ordered", "received", "reimbursed", "gifted"] } as const;

const fetchOrders = (view: keyof typeof VIEWS) => sb().from("pur_requests")
  .select("id, num, title, status, pays, check_in, subteam, needed_by, expected_on, est_total, approved_total, actual_total, vendor:pur_vendors(name), order:pur_orders(po_no, expected_on, tracking_url), lines:pur_lines(id, name, part_no, qty, qty_received, unit_price, condition, inventory_item_id, expected_on)")
  .in("status", [...VIEWS[view]]).order("num", { ascending: false }).limit(100);

/** Purchases orders read straight from Supabase (Purchases RLS decides what each person sees). */
export default function Orders() {
  const { ready, can } = useInv();
  const [view, setView] = useState<keyof typeof VIEWS>("open");
  const [data, setData] = useState<{ view: string; rows: Req[] } | null>(null);
  const rows = data?.view === view ? data.rows : null;
  const [parts, setParts] = useState<Record<string, { code: string; name: string }>>({});
  const [err, setErr] = useState<string | null>(null);
  const [linking, setLinking] = useState<{ line: Line; checkInOff: boolean } | null>(null);

  const load = useCallback(() => fetchOrders(view).then(async ({ data, error }) => {
    if (error) { setErr(error.message); return; }
    const list = (data ?? []) as unknown as Req[];
    setErr(null);
    setData({ view, rows: list });
    const ids = [...new Set(list.flatMap((r) => r.lines.map((l) => l.inventory_item_id)).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: ps } = await sb().from("inv_parts").select("id, code, name").in("id", ids);
      setParts(Object.fromEntries((ps ?? []).map((p) => [p.id as string, { code: p.code as string, name: p.name as string }])));
    }
  }), [view]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  return (
    <InvPage eyebrow="Orders" title="Orders" sub="Purchases orders and what's coming in. Receiving happens in Purchases and adds the stock here."
      actions={<Link href="/portal/purchases/new" className={btnCta}>New request</Link>}>
      <div className="mb-4 flex gap-1" role="tablist">
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`rounded-full px-3 py-1.5 text-sm ${view === v ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border border-[color:var(--p-border-strong)]"}`}>
            {v === "open" ? "Open" : v === "received" ? "Received" : "All"}
          </button>
        ))}
      </div>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? <Loading /> : rows.length === 0 ? <Empty>No orders here that you can see.</Empty> : (
        <div className="grid gap-3">
          {rows.map((r) => (
            <section key={r.id} className={`${card} p-4`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/portal/purchases/${r.id}`} className="font-display text-lg font-bold text-[color:var(--p-text)]">#{r.num} · {r.title}</Link>
                <span className="font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{r.status}</span>
              </div>
              <p className={`text-sm ${muted}`}>
                {[r.vendor?.name, r.order?.po_no && `PO ${r.order.po_no}`, money(r.actual_total ?? r.approved_total ?? r.est_total), r.subteam,
                  (r.order ? r.order.expected_on : r.expected_on) && `expected ${shortDate((r.order ? r.order.expected_on : r.expected_on)!)}`].filter(Boolean).join(" · ")}
                {r.order?.tracking_url && <> · <a href={r.order.tracking_url} target="_blank" rel="noreferrer" className="underline">Tracking ↗</a></>}
              </p>
              <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                {r.lines.map((l) => {
                  const p = l.inventory_item_id ? parts[l.inventory_item_id] : null;
                  return (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span className="min-w-0">{l.name}{l.part_no ? <span className={muted}> · {l.part_no}</span> : ""}
                        <span className={`block text-xs ${muted}`}>{r.pays === "person" && !r.check_in ? "Bought by a member, not being checked in" : `${qty(l.qty_received)} of ${qty(l.qty)} received`}{l.expected_on && l.qty_received < l.qty ? ` · expected ${shortDate(l.expected_on)}` : ""}</span></span>
                      {p ? <Link href={partHref(p.code)} className="text-xs font-semibold text-[color:var(--p-accent)] underline">→ {p.name}</Link>
                        : can("edit_parts") ? <button type="button" className={btnSmall} onClick={() => setLinking({ line: l, checkInOff: r.pays === "person" && !r.check_in })}>Link to part</button>
                        : <span className={`text-xs ${muted}`}>Not linked</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {linking && <LinkSheet {...linking} onClose={() => setLinking(null)} onDone={() => { setLinking(null); load(); }} />}
    </InvPage>
  );
}
