"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { receiveAll, receiveLine, setCheckIn } from "@/app/portal/purchases/actions";
import { money, partHref, qty, shortDate } from "@/lib/inventory";
import { rpc, sb } from "@/lib/inventory-client";
import { CONDITIONS, receivableNow } from "@/lib/purchases";
import { CARRIERS, trackUrl } from "@/lib/tracking";
import { LinkSheet } from "./LinkSheet";
import { NewPartSheet } from "./NewPartSheet";
import { fetchOrders, left, linesIn, notChecked, statusText, type Line, type Req, type View } from "./orders-data";
import { InvPage, useInv } from "./shell";
import { Empty, ErrorLine, Loading, Toaster, btnCta, btnSmall, card, inputBase, muted, toast } from "./ui";

const VIEWS: { key: View; label: string }[] = [{ key: "open", label: "Open" }, { key: "received", label: "Received" }, { key: "all", label: "All" }];


/** `?order=12` (from Inventory's Home) goes straight to that order. */
export default function OrdersPage() {
  const want = useSearchParams().get("order");
  return <Orders key={want ?? ""} want={want} />;
}

function Orders({ want }: { want: string | null }) {
  const { ready, can } = useInv();
  const [view, setView] = useState<View>("open");
  const [data, setData] = useState<{ view: View; rows: Req[] } | null>(null);
  const rows = data?.view === view ? data.rows : null;
  const [parts, setParts] = useState<Record<string, { code: string; name: string }>>({});
  const [pur, setPur] = useState({ receive: false, order: false });
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ kind: "link" | "new"; line: Line; req: Req } | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await fetchOrders(view);
      setErr(null);
      setData({ view, rows: list });
      const ids = [...new Set(list.flatMap((r) => r.lines.map((l) => l.inventory_item_id)).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: ps } = await sb().from("inv_parts").select("id, code, name").in("id", ids);
        setParts(Object.fromEntries((ps ?? []).map((p) => [p.id as string, { code: p.code as string, name: p.name as string }])));
      }
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load the orders."); }
  }, [view]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set after the fetch
  useEffect(() => { if (ready) load(); }, [ready, load]);
  useEffect(() => {
    Promise.all([rpc<boolean>("pur_can", { want: "receive" }), rpc<boolean>("pur_can", { want: "order" })])
      .then(([receive, order]) => setPur({ receive, order })).catch(() => {});
  }, []);
  // Once per visit, so receiving something doesn't jump back up. Next keeps a page you leave, so leaving starts it over.
  const jumped = useRef(false);
  useEffect(() => {
    if (!want) return;
    return () => { jumped.current = false; setView("open"); };
  }, [want]);
  useEffect(() => {
    const el = want && rows && !jumped.current ? document.getElementById(`order-${want}`) : null;
    if (!el) return;
    jumped.current = true;
    el.scrollIntoView({ block: "center" });
  }, [want, rows]);
  const canLink = can("edit_parts") || pur.receive || pur.order;

  return (
    <InvPage eyebrow="Orders" title="Orders" sub="What's been bought in Purchases. Items stay under Open until they arrive, and receiving them adds the stock here."
      actions={<Link href="/portal/purchases/new" className={btnCta}>New request</Link>}>
      <div className="mb-4 flex gap-1" role="tablist">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" role="tab" aria-selected={view === v.key} onClick={() => setView(v.key)}
            className={`rounded-full px-3 py-1.5 text-sm ${view === v.key ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border border-[color:var(--p-border-strong)]"}`}>
            {v.label}
          </button>
        ))}
      </div>
      <ErrorLine>{err}</ErrorLine>
      {!rows ? !err && <Loading /> : rows.length === 0 ? <Empty>No orders here that you can see.</Empty> : (
        <div className="grid gap-3">
          {rows.map((r) => {
            const shown = linesIn(r, view);
            const toCome = r.lines.filter((l) => left(l) > 0);
            const receiving = pur.receive && view !== "received" && receivableNow(r) && toCome.length > 0;
            const waiting = !notChecked(r) && toCome.length > 0;
            const due = r.order && r.pays === "team" ? r.order.expected_on : r.expected_on;
            return (
              <section key={r.id} id={`order-${r.num}`} className={`${card} p-4 ${String(r.num) === want ? "ring-2 ring-[color:var(--p-accent)]" : ""}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/portal/purchases/${r.id}`} className="font-display text-lg font-bold text-[color:var(--p-text)]">#{r.num} · {r.title}</Link>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">
                      {statusText(r)}
                    </span>
                    {/* "Everything arrived" marks it all as good, so not while something that came was damaged or wrong. */}
                    {receiving && !toCome.some(cameBad) && <Act label="Everything arrived" run={() => receiveAll(r.id)} 
                      done={toCome.some((l) => !l.inventory_item_id) ? "Everything is checked in. Some items aren't in Inventory yet: add them under Received." : "Everything is checked in and added to stock."} onDone={load} />}
                    {pur.receive && notChecked(r) && r.status !== "submitted" && <Act label="Check these items in" run={() => setCheckIn(r.id, true)} done="Now under Open until its items are received." onDone={load} />}
                  </span>
                </div>
                <p className={`text-sm ${muted}`}>
                  {[r.vendor?.name, r.order?.po_no && `PO ${r.order.po_no}`, money(r.actual_total ?? r.approved_total ?? r.est_total), r.subteam,
                    waiting && due && `expected ${shortDate(due)}`].filter(Boolean).join(" · ")}
                  {[...(r.order?.ships ?? []), ...r.ships].map((s) => { const url = trackUrl(s); return !url ? <span key={s.id}> · Tracking # {s.number}</span> : <span key={s.id}> · <a href={url} target="_blank" rel="noreferrer" className="underline">{s.carrier === "other" ? "Tracking" : CARRIERS[s.carrier]}{s.status === "delivered" ? " (delivered)" : ""} ↗</a></span>; })}
                </p>
                <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                  {shown.map((l) => {
                    const p = l.inventory_item_id ? parts[l.inventory_item_id] : null;
                    return (
                      <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0 break-words">{l.name}{l.part_no ? <span className={muted}> · {l.part_no}</span> : ""}
                          <span className={`block text-xs ${muted}`}>{lineNote(r, l, view)}</span>
                          {p && <Link href={partHref(p.code)} className="text-xs font-semibold text-[color:var(--p-accent)] underline">→ {p.name}</Link>}
                          {!l.inventory_item_id && !canLink && <span className={`text-xs ${muted}`}>Not in Inventory</span>}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {!l.inventory_item_id && canLink && <>
                            {can("add_parts") && <button type="button" className={btnSmall} onClick={() => setSheet({ kind: "new", line: l, req: r })}>Add to Inventory</button>}
                            <button type="button" className={btnSmall} onClick={() => setSheet({ kind: "link", line: l, req: r })}>Link to part</button>
                          </>}
                          {receiving && left(l) > 0 && (cameBad(l)
                            ? <Link href={`/portal/purchases/${r.id}`} className="text-xs underline">Sort it out on the purchase</Link>
                            : <Receive key={`${l.id}:${l.qty_received}`} line={l} onDone={load} />)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {sheet?.kind === "link" && <LinkSheet line={sheet.line} checkInOff={notChecked(sheet.req)} onClose={() => setSheet(null)} onDone={() => { setSheet(null); load(); }} />}
      {sheet?.kind === "new" && <NewPartSheet line={sheet.line} vendorId={sheet.req.vendor_id} checkInOff={notChecked(sheet.req)} onClose={() => setSheet(null)}
        onDone={(name) => { setSheet(null); toast({ text: `${name} is now in Inventory.` }); load(); }} />}
      <Toaster />
    </InvPage>
  );
}

/** Some of it came, but damaged or wrong. The purchase page has the full controls for that. */
const cameBad = (l: Line) => Number(l.qty_received) > 0 && (l.condition ?? "good") !== "good";

function lineNote(r: Req, l: Line, view: View) {
  if (notChecked(r)) return `${qty(l.qty)} bought by a member, not being checked in`;
  const bad = cameBad(l) ? ` (${l.condition === "wrong" ? "wrong item" : l.condition})` : "";
  if (view === "received") return `${qty(l.qty_received)} received${bad}${left(l) > 0 ? `, ${qty(left(l))} still open` : ""}`;
  const got = Number(l.qty_received) > 0 ? `${qty(l.qty_received)} of ${qty(l.qty)} received${bad}` : "";
  if (left(l) === 0) return got;
  return [got ? `${qty(left(l))} still to come` : `${qty(l.qty)} to come`, got, l.expected_on && `expected ${shortDate(l.expected_on)}`,
    r.status === "submitted" ? "not approved yet" : r.status === "approved" && r.pays === "team" ? "not ordered yet" : ""].filter(Boolean).join(" · ");
}

/** A button that runs a Purchases action, then reloads the list. */
function Act({ label, run, done, onDone }: { label: string; run: () => Promise<{ error?: string }>; done: string; onDone: () => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={btnSmall} disabled={pending} onClick={() => start(async () => {
      const r = await run();
      toast(r.error ? { text: r.error, bad: true } : { text: done });
      await onDone();
    })}>{pending ? "…" : label}</button>
  );
}

/** Check in what just arrived. Unlike the Receiving page, the number is only what came now, not the total so far. */
function Receive({ line, onDone }: { line: Line; onDone: () => Promise<void> }) {
  const [n, setN] = useState(String(left(line)));
  const [cond, setCond] = useState("good");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const go = () => start(async () => {
    const now = Number(n);
    if (!(now > 0)) { toast({ text: "Type how many arrived.", bad: true }); return; }
    // Purchases stores the total so far, so make sure nobody else checked some in since this list loaded.
    const { data: cur } = await sb().from("pur_lines").select("qty_received").eq("id", line.id).maybeSingle();
    if (!cur || Number(cur.qty_received) !== Number(line.qty_received)) {
      toast({ text: "Someone else just updated this item. Check the numbers and try again.", bad: true });
      await onDone();
      return;
    }
    const r = await receiveLine(line.id, Number(line.qty_received) + now, cond, note);
    if (r.error) { toast({ text: r.error, bad: true }); return; }
    toast({ text: cond !== "good" ? `${qty(now)} checked in as ${cond === "wrong" ? "the wrong item" : cond}. Not added to stock.`
      : line.inventory_item_id ? `${qty(now)} received and added to stock.` : `${qty(now)} received. It isn't in Inventory yet: add it under Received.` });
    await onDone();
  });
  const small = `${inputBase} py-0.5 text-xs`;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <input value={n} onChange={(e) => setN(e.target.value)} inputMode="decimal" className={`${small} w-16`} aria-label={`How many ${line.name} arrived now`} />
      <select value={cond} onChange={(e) => setCond(e.target.value)} className={small} aria-label="Condition">
        {/* The condition covers the whole item, so what already came in good stays good. */}
        {CONDITIONS.filter((c) => c.key === "good" || Number(line.qty_received) === 0).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
      {cond !== "good" && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's wrong" className={`${small} w-36`} aria-label="Note" />}
      <button type="button" className={btnSmall} disabled={pending} onClick={go}>{pending ? "…" : "Received"}</button>
    </span>
  );
}
