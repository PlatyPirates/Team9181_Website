import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import {
  budgetInfo, canOpenInventory, fundOptions, loadFiles, loadLines, loadLinkedParts, loadOrders, loadRequest, loadRules, loadShipments, loadSplits, peopleNames, requirePur, waitingCounts,
} from "@/lib/purchases-server";
import { canEdit, editLabel, CONDITIONS, PAYOUT_METHODS, PRIORITY, lineTotal, money, priceChange, receivableNow, ref, shortDate, todayCT, vendorUrl, wholeArrival, type LineHistory } from "@/lib/purchases";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { addReturn, makeGift, payOut, putBackGift, reclassify, receiveAll, recordGift, refundReceived, saveReceiptTotal, setCheckIn, undoGift, undoPayout, updateOrder } from "../actions";
import { GiftPart } from "../_components/GiftPart";
import { TrackingPanel } from "../_components/Tracking";
import { AUTO_TRACKING, carriersOn } from "@/lib/tracking-carriers";
import { ActButton, ArrivalDates, CancelButton, DecidePanel, EditButton, FileBox, LinePart, OwnerActions, ReceiveRow } from "../_components/client";
import {
  Field, Flag, errorBox, PriorityChip, StatusChip, faint, inputBase, inputCls, linkCls, muted, panel, sectionTitle, capsNew,
} from "../_components/ui";
import { indentLabel } from "@/lib/finance";
import { cycleLabel, remindLabel } from "@/lib/subscriptions";
import { taskHref, tsk } from "@/lib/tasks";
import { countedTotal, sumReceipts } from "@/lib/receipts";
import PurPage from "../_components/PurPage";

export const metadata: Metadata = { title: "Purchase · Purchases" };

const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) : "");

export default async function PurchasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ receipt?: string }> }) {
  const { id } = await params;
  const { receipt: receiptUpload } = await searchParams;
  const ctx = await requirePur(`/portal/purchases/${id}`);
  const sb = await createClient();
  const r = await loadRequest(sb, id);
  if (!r) notFound();

  const [lines, orders, files, waiting, rules, { data: canApprove }, { data: approvals }, { data: activity }, { data: payout }, info, { data: finDetail }, { data: held }] = await Promise.all([
    loadLines(sb, [id]),
    loadOrders(sb, [r.order_id]),
    loadFiles(sb, { requestId: id, orderId: r.order_id }),
    waitingCounts(),
    r.status === "submitted" ? loadRules(sb, id) : Promise.resolve(null),
    sb.rpc("pur_can_approve", { req: id }),
    sb.from("pur_approvals").select("id, approver_id, decision, note, amount, superseded, signoff, created_at").eq("request_id", id).order("created_at"),
    sb.from("pur_activity").select("id, at, actor_id, action, detail").eq("request_id", id).order("at", { ascending: false }).limit(60),
    sb.from("pur_payouts").select("*").eq("request_id", id).maybeSingle(),
    budgetInfo(sb, r.category_id, r.season ?? ctx.currentSeason, r.fund_id),
    sb.rpc("fin_can", { want: "view_detail" }),
    sb.rpc("tsk_waiting_on", { p_purchase: id }),
  ]);
  const waitingTasks = (held ?? []) as { n: number; title: string; board: string }[];
  const linkedOrder = r.order_id ? orders.get(r.order_id) ?? null : null;
  // Switched to "the buyer paid" after it was ordered: the order stays on record, but it no longer sets the cost or dates.
  const order = r.pays === "team" ? linkedOrder : null;
  const lineIds = lines.map((l) => l.id);
  // Price history while the price still matters (before it's ordered).
  const showPrices = ["draft", "submitted", "approved"].includes(r.status) || r.overrun_pending;
  const [{ data: returns }, { data: siblings }, { data: payPref }, accountsRes, { data: hist }, linkedParts, inventory, splits, ships] = await Promise.all([
    lineIds.length ? sb.from("pur_returns").select("*").in("line_id", lineIds).order("created_at") : Promise.resolve({ data: [] }),
    r.order_id ? sb.from("pur_requests").select("id, num, title").eq("order_id", r.order_id).neq("id", id) : Promise.resolve({ data: [] }),
    ctx.can("pay_out") && r.requested_by ? sb.from("pur_payout_prefs").select("method, handle").eq("user_id", r.requested_by).maybeSingle() : Promise.resolve({ data: null }),
    ctx.can("pay_out") ? sb.from("fin_accounts").select("id, name").is("archived_at", null).order("sort") : Promise.resolve({ data: [] }),
    showPrices && lineIds.length ? sb.rpc("pur_line_history", { p_request: id }) : Promise.resolve({ data: [] }),
    loadLinkedParts(sb, lines),
    ctx.can("order") || ctx.can("receive") ? canOpenInventory(sb) : Promise.resolve(false),
    loadSplits(sb, r),
    loadShipments(sb, [r.order_id], [id, r.split_from]),
  ]);
  const splitFiles = splits.length ? (await sb.from("pur_files").select("request_id").eq("kind", "receipt").in("request_id", splits.map((s) => s.id))).data ?? [] : [];
  const histBy = new Map(((hist ?? []) as LineHistory[]).filter((h) => h.last_price != null).map((h) => [h.line_id, h]));
  const { data: subRow } = r.sub_id ? await sb.from("fin_subscriptions").select("id").eq("id", r.sub_id).maybeSingle() : { data: null };
  const subVisible = !!subRow;
  const names = await peopleNames(sb, [
    r.requested_by, r.sub_owner, r.gifted_by, order?.placed_by, payout?.paid_by,
    ...(approvals ?? []).map((a) => a.approver_id as string), ...(activity ?? []).map((a) => a.actor_id as string),
    ...lines.map((l) => l.received_by),
  ]);

  const mine = r.requested_by === ctx.me.id;
  // A Lead may confirm their own gift; the history says so. Anyone else's needs a second person.
  const confirmOwn = mine && ctx.me.role === "lead";
  const vendor = ctx.vendors.find((v) => v.id === r.vendor_id);
  const fund = ctx.funds.find((f) => f.id === r.fund_id);
  const method = order?.method_id ? ctx.methods.find((m) => m.id === order.method_id) : null;
  const subtotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const today = todayCT();
  const checkable = receivableNow(r);
  const receivable = ctx.can("receive") && checkable;
  const allIn = lines.length > 0 && lines.every((l) => l.qty_received >= l.qty);
  const canLink = inventory && !["draft", "declined", "cancelled"].includes(r.status);
  const canSetCheckIn = r.pays === "person" && (mine || ctx.can("receive") || ctx.can("order")) && ["submitted", "approved", "reimbursed", "gifted"].includes(r.status);
  const staff = ctx.can("order") || ctx.can("approve") || ctx.can("approve_big");
  const canCancelAsStaff = !mine && !["received", "reimbursed", "gifted", "declined", "cancelled"].includes(r.status)
    && (ctx.can("approve_big") || ctx.can("order") || (ctx.can("approve") && r.status === "submitted"));
  const edit = canEdit(r, ctx.me) ? editLabel(r) : null;
  const decideMode = canApprove ? (r.status === "submitted" ? "approve" : r.overrun_pending ? "overrun" : r.review_pending ? "review" : null) : null;
  // Part of it was gifted, or this is that part: one receipt covers both.
  const split = splits.length > 0;
  const receiptOn = splits.find((s) => splitFiles.some((f) => f.request_id === s.id));
  const hasReceipt = files.some((f) => f.request_id === id && f.kind === "receipt") || !!receiptOn;
  const best = (x: typeof r) => x.actual_total ?? x.approved_total ?? x.est_total;
  const together = Math.round([r, ...splits].reduce((s, x) => s + best(x), 0) * 100) / 100;
  // The receipts fill in the total and date until the buyer saves their own: all of them together, or the newest one when that's not certain.
  const paying = files.filter((f) => f.request_id === id && f.kind === "receipt");
  const sum = sumReceipts(paying.map((f) => f.receipt));
  const newest = paying.findLast((f) => f.receipt)?.receipt ?? null;
  const read = paying.length && !sum.unread && !sum.twins ? { total: sum.total, bought_on: sum.boughtOn } : newest && { total: countedTotal(newest), bought_on: newest.bought_on };
  // A shared receipt is for both parts, so only this part's share of it counts here.
  const estTogether = [r, ...splits].reduce((s, x) => s + x.est_total, 0);
  const scanned = read && split ? { ...read, total: read.total != null && estTogether > 0 ? Math.round(read.total * r.est_total / estTogether * 100) / 100 : null } : read;
  const canGiftPart = (mine || ctx.me.role === "lead") && !r.gift && r.recurring === "none" && ["submitted", "approved"].includes(r.status)
    && !(r.pays === "team" && r.order_id) && (lines.length > 1 || lines.some((l) => l.qty > 1 && l.qty_received === 0));
  const canTrack = (mine && r.pays === "person") || ctx.can("order") || ctx.can("receive");
  const trackable = r.pays === "team" ? !!order : !["draft", "declined", "cancelled"].includes(r.status);
  const arrival = wholeArrival(r, order);
  const canSetArrival = r.pays === "team" ? r.status === "ordered" && !!order && (ctx.can("order") || ctx.can("receive"))
    : (mine || ctx.can("order") || ctx.can("receive")) && ["submitted", "approved", "reimbursed", "gifted"].includes(r.status);
  const fileProps = (f: (typeof files)[number]) => ({ id: f.id, name: f.name, kind: f.kind, bucket: f.bucket, path: f.path, url: f.url, receipt: f.receipt });
  const vendorCheck = { vendor: vendor?.name ?? null, taxExempt: !!vendor?.tax_exempt, boughtOn: r.purchased_on };
  const returnsByLine = new Map<string, Record<string, unknown>[]>();
  for (const x of (returns ?? []) as Record<string, unknown>[]) returnsByLine.set(x.line_id as string, [...(returnsByLine.get(x.line_id as string) ?? []), x]);

  return (
    <PurPage active="home" ctx={ctx} waiting={waiting} over={`BUY · ${ref(r.num)}`} title={r.title} sub={<>
        <span className="flex flex-wrap items-center gap-3">
          <StatusChip r={r} />
          <span className="font-mono text-lg font-bold tabular-nums text-[color:var(--p-text)]">{money(r.actual_total ?? r.approved_total ?? r.est_total)}</span>
          <PriorityChip p={r.priority} />
          {r.emergency && <Flag tone="warn">Emergency buy</Flag>}
          {r.recurring !== "none" && <Flag tone="info">{r.recurring === "renewal" ? "Renewal" : "Subscription"} · {cycleLabel(r.sub_cycle_months).toLowerCase()}</Flag>}
        </span>
      </>}>
      {r.closed_note && ["declined", "cancelled"].includes(r.status) && (
        <p className={`${panel} mt-4 text-sm`}><b>{r.status === "declined" ? "Declined" : "Cancelled"}:</b> {r.closed_note}</p>
      )}

      {receiptUpload === "failed" && !hasReceipt && (
        <p className={`${errorBox} mt-4`} role="alert">Your request was saved, but the receipt didn&apos;t upload. Add it again under Files.</p>
      )}

      {waitingTasks.length > 0 && (
        <p className={`${panel} mt-4 text-sm`}><b>Waiting on this order:</b> {waitingTasks.map((t, i) => <span key={t.n}>{i > 0 && ", "}<Link href={taskHref(t.n)} className={linkCls}>{tsk(t.n)} {t.title}</Link> ({t.board})</span>)}</p>
      )}

      {mine && (
        <div className="mt-4"><OwnerActions id={id} status={r.status} neverSubmitted={!r.submitted_at} edit={edit} /></div>
      )}
      {canCancelAsStaff && <div className="mt-4"><CancelButton id={id} edit={edit} /></div>}
      {!mine && !canCancelAsStaff && edit && <div className="mt-4"><EditButton id={id} label={edit} /></div>}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          {decideMode && (
            <section className={`${panel} border-2 !border-[color:var(--p-cta-bg)]`}>
              <h2 className={sectionTitle}>{decideMode === "approve" ? "Your decision" : decideMode === "overrun" ? (r.edited_from != null ? "The total changed" : "The cost went up") : "Emergency buy to review"}</h2>
              {decideMode === "approve" && rules && (
                <p className={`mt-1 text-sm ${muted}`}>
                  Needs {rules.needed === 2 ? "two approvals" : "one approval"}{rules.big ? " from someone who can approve large purchases" : ""}
                  {rules.signoff ? ", including a Finance sign-off" : ""}{rules.reason ? ` (${rules.reason})` : ""}.
                </p>
              )}
              {decideMode === "overrun" && <p className={`mt-1 text-sm ${muted}`}>{r.edited_from != null && <>It was edited after it was bought: the total went from {money(r.edited_from)} to {money(r.est_total)}. The history shows what changed. </>}Approved at {money(r.approved_total)}{r.actual_total != null && <>, actual cost {money(r.actual_total)}</>}.</p>}
              {decideMode === "review" && <p className={`mt-1 text-sm ${muted}`}>It was approved automatically under the emergency limit. Check it looks right.</p>}
              <div className="mt-3">
                <DecidePanel id={id} mode={decideMode} categories={ctx.tree.options("out")} funds={fundOptions(ctx)} categoryId={r.category_id} fundId={r.fund_id} />
              </div>
            </section>
          )}

          <section className={panel}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className={sectionTitle}>Items</h2>
              {receivable && !allIn && <ActButton action={receiveAll.bind(null, id)} label="Everything arrived" />}
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className={`border-b border-[color:var(--p-border)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)] ${capsNew}`}>
                    <th className="py-1.5 pr-2">Item</th><th className="py-1.5 pr-2 text-right">Qty</th><th className="py-1.5 pr-2 text-right">Each</th>
                    <th className="py-1.5 pr-2 text-right">Total</th>{checkable && <th className="py-1.5 pl-3">Arrived</th>}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-b border-[color:var(--p-border)] align-top">
                      <td className="py-2 pr-2">
                        {l.url ? <a href={l.url} target="_blank" rel="noreferrer" className={linkCls}>{l.name}</a> : l.name}
                        {l.part_no && <span className={`ml-2 font-mono text-xs ${faint}`}>{l.part_no}</span>}
                        <LinePart line={l} part={l.inventory_item_id ? linkedParts[l.inventory_item_id] ?? null : null} canLink={canLink} checkInOff={r.pays === "person" && !r.check_in} />
                        {(() => {
                          const h = histBy.get(l.id);
                          if (!h) return null;
                          const ch = priceChange(Number(l.unit_price), Number(h.last_price));
                          return (
                            <div className={`mt-0.5 text-xs ${muted}`}>
                              {h.match === "name" ? "Similar item last " : "Last "}bought for <span className="font-mono">{money(Number(h.last_price))}</span>
                              {h.last_vendor ? ` at ${h.last_vendor}` : ""}{h.last_on ? `, ${shortDate(h.last_on, true)}` : ""}
                              {h.last_request && h.last_num != null && <> (<Link href={`/portal/purchases/${h.last_request}`} className={linkCls}>{ref(h.last_num)}</Link>)</>}
                              {h.low_price != null && Number(h.low_price) < Number(h.last_price) && <> · lowest <span className="font-mono">{money(Number(h.low_price))}</span>{h.low_vendor ? ` at ${h.low_vendor}` : ""}</>}
                              {ch && ch.pct !== 0 && <> · {ch.pct > 15 ? <Flag tone="bad">{ch.label}</Flag> : ch.label}</>}
                            </div>
                          );
                        })()}
                        {(returnsByLine.get(l.id) ?? []).map((x) => (
                          <div key={x.id as string} className={`mt-1 text-xs ${muted}`}>
                            Return{x.rma_no ? ` · RMA ${x.rma_no}` : ""}{x.reason ? ` · ${x.reason}` : ""}
                            {x.refund_received_on ? ` · refunded ${money(Number(x.refund_amount))} on ${shortDate(x.refund_received_on as string)}`
                              : x.refund_expected ? ` · expecting ${money(Number(x.refund_expected))}` : ""}
                            {!x.refund_received_on && ctx.can("order") && (
                              <ActionForm action={refundReceived.bind(null, x.id as string)} submitLabel="Refund came in" className="mt-1 flex flex-wrap items-center gap-2">
                                <input name="refund_amount" placeholder="Amount" defaultValue={x.refund_expected ? String(x.refund_expected) : ""} inputMode="decimal" className={`${inputBase} w-24 py-0.5 text-xs`} aria-label="Refund amount" />
                                <input name="refund_received_on" type="date" defaultValue={today} className={`${inputBase} py-0.5 text-xs`} aria-label="Refund date" />
                              </ActionForm>
                            )}
                          </div>
                        ))}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">{l.qty}</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{money(l.unit_price)}</td>
                      <td className="py-2 pr-2 text-right font-mono tabular-nums">{money(lineTotal(l))}</td>
                      {checkable && (
                        <td className="py-2 pl-3">
                          <div className="text-xs">
                            {l.qty_received > 0
                              ? <>{l.qty_received} of {l.qty}{l.condition && l.condition !== "good" ? <b className="text-[color:var(--p-error-text)]"> · {CONDITIONS.find((c) => c.key === l.condition)?.label}</b> : ""}
                                {l.received_by ? <span className={faint}> · {names[l.received_by]}, {dt(l.received_at)}</span> : null}
                                {l.receive_note ? <span className={faint}> · {l.receive_note}</span> : null}</>
                              : <span className={faint}>Not yet</span>}
                            {l.qty_received < l.qty && (l.expected_on ?? arrival) && (
                              <span className={(l.expected_on ?? arrival)! < today ? "font-semibold text-[color:var(--p-error-text)]" : faint}> · expected {shortDate((l.expected_on ?? arrival)!)}</span>
                            )}
                          </div>
                          <div className="mt-1"><ReceiveRow line={l} canReceive={receivable} /></div>
                          {r.pays === "team" && l.condition && l.condition !== "good" && (ctx.can("order") || ctx.can("receive")) && !(returnsByLine.get(l.id) ?? []).length && (
                            <ActionForm action={addReturn.bind(null, l.id)} submitLabel="Start a return" className="mt-1 flex flex-wrap items-center gap-2">
                              <input name="rma_no" placeholder="RMA #" className={`${inputBase} w-24 py-0.5 text-xs`} aria-label="RMA number" />
                              <input name="refund_expected" placeholder="Refund $" inputMode="decimal" className={`${inputBase} w-24 py-0.5 text-xs`} aria-label="Expected refund" />
                              <input name="reason" placeholder="Reason" className={`${inputBase} w-36 py-0.5 text-xs`} aria-label="Reason" />
                            </ActionForm>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-sm">
                  <tr><td colSpan={3} className={`py-1 pr-2 text-right ${muted}`}>Items</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(subtotal)}</td></tr>
                  {!order && <>
                    <tr><td colSpan={3} className={`py-1 pr-2 text-right ${muted}`}>Shipping (est.)</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(r.est_shipping)}</td></tr>
                    <tr><td colSpan={3} className={`py-1 pr-2 text-right ${muted}`}>Tax (est.)</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(r.est_tax)}</td></tr>
                  </>}
                  <tr className="font-semibold"><td colSpan={3} className="py-1 pr-2 text-right">Estimate</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(r.est_total)}</td></tr>
                  {r.approved_total != null && <tr><td colSpan={3} className={`py-1 pr-2 text-right ${muted}`}>Approved</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(r.approved_total)}</td></tr>}
                  {r.actual_total != null && <tr className="font-semibold"><td colSpan={3} className="py-1 pr-2 text-right">Actual</td><td className="py-1 pr-2 text-right font-mono tabular-nums">{money(r.actual_total)}</td></tr>}
                </tfoot>
              </table>
            </div>
            {canGiftPart && <GiftPart id={id} lines={lines} extra={r.est_shipping + r.est_tax} offering={r.pays === "team"} />}
          </section>

          {split && (
            <section className={panel}>
              <h2 className={sectionTitle}>{r.split_from ? "Part of another purchase" : "Part of this was gifted"}</h2>
              <ul className="mt-2 grid gap-1 text-sm">
                {splits.map((s) => <li key={s.id}><Link href={`/portal/purchases/${s.id}`} className={linkCls}>{ref(s.num)} {s.title}</Link> · <span className="font-mono tabular-nums">{money(best(s))}</span> · {s.gift ? "gift" : s.pays === "person" ? "to be paid back" : "paid by the team"}</li>)}
              </ul>
              <p className={`mt-2 text-sm ${muted}`}>Together they come to {money(together)}. They share one receipt{receiptOn && !paying.length ? <>, which is on <Link href={`/portal/purchases/${receiptOn.id}`} className={linkCls}>{ref(receiptOn.num)}</Link></> : ""}, so enter only this part&apos;s share as its receipt total.</p>
              {r.split_from && r.gift && r.status === "approved" && (mine || ctx.me.role === "lead") && splits.some((s) => s.id === r.split_from) && (
                <p className="mt-2 text-sm"><ActButton action={putBackGift.bind(null, id)} label="Put these items back" confirm="Yes, put them back" after={`/portal/purchases/${r.split_from}`} /></p>
              )}
            </section>
          )}

          {(canSetArrival || (r.pays === "person" && (arrival || lines.some((l) => l.expected_on)))) && !allIn && (
            <section className={panel}>
              <h2 className={sectionTitle}>Arrival</h2>
              <p className={`mt-1 text-sm ${muted}`}>{arrival ? `Expected ${shortDate(arrival, true)}` : lines.some((l) => l.expected_on && l.qty_received < l.qty) ? "No date for everything" : "No date yet"}{lines.some((l) => l.expected_on && l.qty_received < l.qty) ? ", except:" : "."}</p>
              <ul className={`text-sm ${muted}`}>
                {lines.filter((l) => l.expected_on && l.qty_received < l.qty).map((l) => <li key={l.id}>{l.name}: {shortDate(l.expected_on!, true)}</li>)}
              </ul>
              {r.pays === "person" && !r.check_in && <p className={`mt-1 text-xs ${faint}`}>It only shows on the Receiving page if checking items in is on.</p>}
              {canSetArrival && <ArrivalDates id={id} lines={lines} whole={arrival} orderWide={!!order && (siblings ?? []).length > 0} />}
            </section>
          )}

          {trackable && (canTrack || ships.length > 0) && <TrackingPanel id={id} ships={ships} canEdit={canTrack} live={carriersOn()} planned={ctx.me.role === "lead" && !AUTO_TRACKING} />}

          {canSetCheckIn && (
            <section className={panel}>
              <h2 className={sectionTitle}>Checking items in</h2>
              <div className={`mt-2 flex flex-wrap items-center gap-2 text-sm ${muted}`}>
                {!r.check_in ? (
                  <>Off for this purchase, so linked items don&apos;t add to Inventory stock. <ActButton action={setCheckIn.bind(null, id, true)} label="Check these items in" /></>
                ) : allIn ? "Everything is checked in." : (
                  <>{r.status === "submitted" ? "Once it's approved, the items show up on the Receiving page." : "The items are on the Receiving page until they're checked in."} Items linked to Inventory add to its stock.{" "}
                    <ActButton action={setCheckIn.bind(null, id, false)} label="Turn off" /></>
                )}
              </div>
            </section>
          )}

          {r.recurring !== "none" && (
            <section className={panel}>
              <h2 className={sectionTitle}>{r.recurring === "renewal" ? "Renewal" : "Subscription"}</h2>
              <dl className={`mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] ${muted}`}>
                <dt>{r.recurring === "renewal" ? "Renews" : "Billed"}</dt><dd className="text-[color:var(--p-text)]">{cycleLabel(r.sub_cycle_months)}{r.sub_auto_renew ? ", automatically" : ", by hand"}</dd>
                <dt>Next date</dt><dd className="text-[color:var(--p-text)]">{r.sub_next_due ? shortDate(r.sub_next_due, true) : "One cycle after approval"}</dd>
                <dt>Owner</dt><dd className="text-[color:var(--p-text)]">{r.sub_owner ? names[r.sub_owner] ?? "—" : names[r.requested_by ?? ""] ?? "The requester"}</dd>
                <dt>Reminder</dt><dd className="text-[color:var(--p-text)]">{remindLabel(r.sub_remind_days)}</dd>
                {r.sub_account && <><dt>Account</dt><dd className="break-words text-[color:var(--p-text)]">{r.sub_account}</dd></>}
                {r.sub_manage_url && <><dt>Manage</dt><dd><a href={r.sub_manage_url} target="_blank" rel="noreferrer" className={linkCls}>Account page ↗</a></dd></>}
              </dl>
              <p className={`mt-3 text-sm ${muted}`}>
                {r.sub_id
                  ? (finDetail || subVisible
                    ? <Link href={`/portal/finances/subscriptions/${r.sub_id}`} className={linkCls}>{r.sub_renews ? "Renewed" : "Active"} in Finances › Subscriptions →</Link>
                    : `${r.sub_renews ? "Renewed" : "Added"} in Finances under Subscriptions & Renewals.`)
                  : r.gift_covers
                    ? "The team isn't taking this on, so it isn't added to Finances."
                  : r.sub_renews
                    ? "When approved, this renews the existing subscription in Finances."
                    : "When approved, this is added to Finances under Subscriptions & Renewals."}
              </p>
            </section>
          )}

          {linkedOrder && !order && (
            <p className={`${panel} text-sm ${muted}`}>
              This was recorded as a team order on {shortDate(linkedOrder.placed_on, true)}{linkedOrder.order_no ? ` (order ${linkedOrder.order_no})` : ""}, then changed to paid by {names[r.requested_by ?? ""] ?? "the buyer"}.
            </p>
          )}

          {order && (
            <section className={panel}>
              <h2 className={sectionTitle}>Order</h2>
              <p className={`mt-1 text-sm ${muted}`}>
                Placed {shortDate(order.placed_on, true)} by {names[order.placed_by ?? ""] ?? "someone"} via {method?.name ?? "—"}
                {order.order_no ? ` · order ${order.order_no}` : ""}{order.po_no ? ` · PO ${order.po_no}` : ""} · total {money(order.total)}
                {order.expected_on && ` · expected ${shortDate(order.expected_on)}`}
              </p>
              {(siblings ?? []).length > 0 && (
                <p className={`mt-1 text-sm ${muted}`}>
                  Same order: {(siblings ?? []).map((s, i) => <span key={s.id as string}>{i ? ", " : ""}<Link href={`/portal/purchases/${s.id}`} className={linkCls}>{ref(s.num as number)} {s.title as string}</Link></span>)}.
                  Shipping and tax are split by item cost.
                </p>
              )}
              {ctx.can("order") && (
                <details className="mt-3">
                  <summary className={`cursor-pointer text-sm ${linkCls}`}>Edit order details</summary>
                  <ActionForm action={updateOrder.bind(null, order.id)} className="mt-3 grid gap-3 sm:grid-cols-3">
                    <Field label="Placed on"><input type="date" name="placed_on" defaultValue={order.placed_on} className={inputCls} /></Field>
                    <Field label="Order #"><input name="order_no" defaultValue={order.order_no ?? ""} className={inputCls} /></Field>
                    <Field label="PO #"><input name="po_no" defaultValue={order.po_no ?? ""} className={inputCls} /></Field>
                    <Field label="Items subtotal"><input name="subtotal" defaultValue={order.subtotal} inputMode="decimal" className={inputCls} /></Field>
                    <Field label="Shipping"><input name="shipping" defaultValue={order.shipping} inputMode="decimal" className={inputCls} /></Field>
                    <Field label="Tax"><input name="tax" defaultValue={order.tax} inputMode="decimal" className={inputCls} /></Field>
                    <Field label="Discount"><input name="discount" defaultValue={order.discount} inputMode="decimal" className={inputCls} /></Field>
                    <Field label="Expected"><input type="date" name="expected_on" defaultValue={order.expected_on ?? ""} className={inputCls} /></Field>
                    <Field label="Notes" wide><input name="notes" defaultValue={order.notes ?? ""} className={inputCls} /></Field>
                  </ActionForm>
                </details>
              )}
            </section>
          )}
          {r.pays === "team" && r.status === "approved" && ctx.can("order") && (
            <p className={`${panel} text-sm`}>Approved and ready to order. <Link href={`/portal/purchases/order${r.vendor_id ? `?vendor=${r.vendor_id}` : ""}`} className={linkCls}>Record the order →</Link></p>
          )}

          {r.gift && (
            <section className={panel}>
              <h2 className={sectionTitle}>{mine ? "Your gift to the team" : `A gift from ${names[r.requested_by ?? ""] ?? "a member"}`}</h2>
              {r.status === "gifted" ? (
                <div className="mt-2 text-sm">
                  {money(r.actual_total)} given{r.gifted_at ? `, confirmed ${dt(r.gifted_at)}${r.gifted_by ? ` by ${names[r.gifted_by] ?? "someone"}${r.gifted_by === r.requested_by ? " (their own gift)" : ""}` : ""}` : ""}.{mine ? " Thank you!" : ""}
                  {ctx.can("pay_out") && <span className="ml-2"><ActButton action={undoGift.bind(null, id)} label="Undo" confirm="Yes, undo this gift" /></span>}
                </div>
              ) : (
                <div className="mt-2 grid gap-3 text-sm">
                  <p className={muted}>{mine ? `It won't be paid back. ${confirmOwn && ctx.can("pay_out") ? "You or someone else" : "Someone else"} still needs to confirm the receipt.` : "Nothing to pay back. Confirm the receipt to count it toward their total."}</p>
                  {!hasReceipt && <p className={muted}>{mine ? "Upload your receipt below." : "Waiting for the receipt."}</p>}
                  {mine && r.status === "approved" && (
                    <ActionForm action={saveReceiptTotal.bind(null, id)} submitLabel="Save receipt total" className="grid gap-3 sm:grid-cols-2">
                      <Field label="Receipt total"><input name="actual_total" defaultValue={r.actual_total ?? scanned?.total ?? ""} inputMode="decimal" className={inputCls} required /></Field>
                      <Field label="Bought on"><input type="date" name="purchased_on" defaultValue={r.purchased_on ?? scanned?.bought_on ?? ""} className={inputCls} /></Field>
                    </ActionForm>
                  )}
                  {ctx.can("pay_out") && (!mine || confirmOwn) && r.status === "approved" && (
                    <ActionForm action={recordGift.bind(null, id)} submitLabel={mine ? "Confirm my own gift" : "Confirm and record gift"} className="grid gap-3 border-t border-[color:var(--p-border)] pt-3 sm:grid-cols-2">
                      {mine && <p className={`sm:col-span-2 ${muted}`}>As a Lead you can confirm this yourself. The history will show that you confirmed your own gift.</p>}
                      <Field label="Receipt total"><input name="amount" defaultValue={r.actual_total ?? r.approved_total ?? ""} inputMode="decimal" className={inputCls} required /></Field>
                    </ActionForm>
                  )}
                </div>
              )}
            </section>
          )}

          {r.pays === "person" && !r.gift && (
            <section className={panel}>
              <h2 className={sectionTitle}>Paying {mine ? "you" : names[r.requested_by ?? ""] ?? "them"} back</h2>
              {payout ? (
                <div className="mt-2 text-sm">
                  Paid {money(Number(payout.amount))} by {PAYOUT_METHODS.find((m) => m.key === payout.method)?.label ?? payout.method} on {shortDate(payout.paid_on as string, true)}
                  {payout.reference ? ` (ref ${payout.reference})` : ""}{payout.paid_by ? `, recorded by ${names[payout.paid_by as string]}` : ""}.
                  {ctx.can("pay_out") && <span className="ml-2"><ActButton action={undoPayout.bind(null, id)} label="Undo" confirm="Yes, undo this payout" /></span>}
                </div>
              ) : (
                <div className="mt-2 grid gap-3 text-sm">
                  {!hasReceipt && <p className={muted}>{mine ? "Upload your receipt below so you can be paid back." : "Waiting for the receipt."}</p>}
                  {mine && r.status === "approved" && (
                    <ActionForm action={saveReceiptTotal.bind(null, id)} submitLabel="Save receipt total" className="grid gap-3 sm:grid-cols-2">
                      <Field label="Receipt total"><input name="actual_total" defaultValue={r.actual_total ?? scanned?.total ?? ""} inputMode="decimal" className={inputCls} required /></Field>
                      <Field label="Bought on"><input type="date" name="purchased_on" defaultValue={r.purchased_on ?? scanned?.bought_on ?? ""} className={inputCls} /></Field>
                    </ActionForm>
                  )}
                  {mine && r.status === "approved" && (
                    <p className={`flex flex-wrap items-center gap-2 ${muted}`}>
                      Don&apos;t need it back? <ActButton action={makeGift.bind(null, id)} label="Make it a gift to the team" confirm="Yes, it's a gift" />
                    </p>
                  )}
                  {ctx.can("pay_out") && !mine && r.status === "approved" && (
                    <>
                      <p className={muted}>
                        {payPref ? <>They prefer <b>{PAYOUT_METHODS.find((m) => m.key === payPref.method)?.label}</b>{payPref.handle ? <>: <span className="font-mono">{payPref.handle as string}</span></> : null}.</> : "They haven't said how they'd like to be paid."}
                      </p>
                      <ActionForm action={payOut.bind(null, id)} submitLabel="Mark paid back" className="grid gap-3 sm:grid-cols-3">
                        <Field label="Amount"><input name="amount" defaultValue={r.actual_total ?? r.approved_total ?? ""} inputMode="decimal" className={inputCls} required /></Field>
                        <Field label="Paid on"><input type="date" name="paid_on" defaultValue={today} className={inputCls} /></Field>
                        <Field label="How">
                          <select name="method" defaultValue={(payPref?.method as string) ?? "zelle"} className={inputCls}>
                            {PAYOUT_METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                          </select>
                        </Field>
                        <Field label="Check # or reference"><input name="reference" maxLength={120} className={inputCls} /></Field>
                        <Field label="From account">
                          <select name="account_id" className={inputCls}>
                            <option value="">—</option>
                            {((accountsRes.data ?? []) as { id: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select>
                        </Field>
                      </ActionForm>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          <section className={panel}>
            <h2 className={sectionTitle}>Files</h2>
            <div className="mt-2">
              <FileBox target={{ requestId: id }} canAdd={(mine || staff || ctx.can("pay_out") || ctx.can("receive")) && !["declined", "cancelled"].includes(r.status)}
                defaultKind={r.pays === "person" ? "receipt" : r.status === "draft" || r.status === "submitted" ? "quote" : "receipt"}
                check={{
                  ...vendorCheck, requestId: id, total: split ? together : best(r),
                  totalLabel: split ? "total with the gifted part" : r.actual_total != null ? (r.pays === "person" ? "total entered" : "actual cost") : r.approved_total != null ? "approved amount" : "estimate",
                  exact: r.actual_total != null && splits.every((s) => s.actual_total != null),
                  canUse: !split && mine && r.pays === "person" && ["draft", "submitted", "approved"].includes(r.status),
                }}
                files={files.filter((f) => f.request_id === id).map((f) => ({ ...fileProps(f), canRemove: f.uploaded_by === ctx.me.id || ctx.can("order") || ctx.can("pay_out") }))} />
              {linkedOrder && (ctx.can("order") || ctx.can("view_all") || (mine && r.pays === "person")) && (
                <div className="mt-4">
                  <h3 className={`font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>Order invoice and receipt</h3>
                  <div className="mt-1">
                    <FileBox target={{ orderId: linkedOrder.id }} canAdd={ctx.can("order")} defaultKind="invoice"
                      check={{ ...vendorCheck, total: linkedOrder.total, totalLabel: "order total", exact: true, canUse: false }}
                      files={files.filter((f) => f.order_id === linkedOrder.id).map((f) => ({ ...fileProps(f), canRemove: ctx.can("order") }))} />
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className={panel}>
            <h2 className={sectionTitle}>History</h2>
            <ul className="mt-2 grid gap-1.5 text-sm">
              {((activity ?? []) as { id: number; at: string; actor_id: string | null; action: string; detail: string | null }[]).map((a) => (
                <li key={a.id}>
                  <span className={`font-mono text-xs ${faint}`}>{dt(a.at)}</span>{" "}
                  <b>{a.action}</b>{a.actor_id ? ` by ${names[a.actor_id] ?? "someone"}` : ""}{a.detail ? <span className={muted}> · {a.detail}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="grid content-start gap-4">
          <div className={`${panel} grid gap-2 text-sm`}>
            <Row k="Requested by">{names[r.requested_by ?? ""] ?? "—"}</Row>
            <Row k="Vendor">{vendor ? <Link href={`/portal/purchases/vendors/${vendor.id}`} className={linkCls}>{vendor.name}</Link> : "—"}
              {vendor?.website && <> · <a href={vendorUrl(vendor.website)!} target="_blank" rel="noreferrer" className={linkCls}>site</a></>}
              {vendor?.tax_exempt && <span className={`block text-xs ${faint}`}>Tax exempt on file</span>}</Row>
            <Row k="Category">{ctx.tree.label(r.category_id, true)}</Row>
            <Row k="Paid from">{r.gift ? "A gift to the team" : fund ? fund.name : "General (unrestricted)"}</Row>
            {r.subteam && <Row k="Sub-team">{r.subteam}</Row>}
            <Row k="Priority">{r.priority ? PRIORITY[r.priority]?.label : "—"}</Row>
            {r.needed_by && <Row k="Needed by"><span className={r.needed_by < today && ["draft", "submitted", "approved", "ordered"].includes(r.status) ? "font-semibold text-[color:var(--p-error-text)]" : ""}>{shortDate(r.needed_by, true)}</span></Row>}
            <Row k="Who pays">{r.gift ? "Out of pocket, a gift to the team" : r.pays === "person" ? "Out of pocket, paid back" : "The team"}</Row>
            {r.invoice_no && <Row k="Invoice #"><span className="break-all font-mono">{r.invoice_no}</span></Row>}
            {r.reason && <Row k="Why">{r.reason}</Row>}
            {r.submitted_at && <Row k="Submitted">{dt(r.submitted_at)}</Row>}
            {r.approved_at && <Row k="Approved">{dt(r.approved_at)}</Row>}
          </div>

          {!r.gift && (info.budget || info.fund) && (
            <div className={`${panel} grid gap-2 text-sm`}>
              {info.budget && (
                <Row k={`Budget: ${ctx.tree.label(info.budget.categoryId)}`}>
                  {money(Math.max(0, info.budget.budget - info.budget.used))} left of {money(info.budget.budget)}
                  {info.budget.used > info.budget.budget && <Flag tone="bad">Over by {money(info.budget.used - info.budget.budget)}</Flag>}
                </Row>
              )}
              {info.fund && fund && (
                <Row k={fund.name}>
                  {info.fund.size != null ? <>{money(Math.max(0, info.fund.size - info.fund.used))} left of {money(info.fund.size)}</> : <>{money(info.fund.used)} spent so far</>}
                  {fund.spend_by && <span className={`block text-xs ${faint}`}>Spend by {shortDate(fund.spend_by, true)}</span>}
                </Row>
              )}
              {r.expense_id && finDetail && <Link href={`/portal/finances/ledger/expense/${r.expense_id}`} className={linkCls}>View in the Finances ledger →</Link>}
            </div>
          )}

          {staff && ["submitted", "approved", "ordered"].includes(r.status) && (
            <details className={panel}>
              <summary className={`cursor-pointer text-sm ${linkCls}`}>Change category, fund or sub-team</summary>
              <ActionForm action={reclassify.bind(null, id)} className="mt-3 grid gap-3">
                <Field label="Category">
                  <select name="category_id" defaultValue={r.category_id ?? ""} className={inputCls}>
                    {ctx.tree.options("out").map((o) => <option key={o.id} value={o.id}>{indentLabel(o)}</option>)}
                  </select>
                </Field>
                <Field label="Paid from">
                  <select name="fund_id" defaultValue={r.fund_id ?? "general"} className={inputCls}>
                    <option value="general">General (unrestricted)</option>
                    {fundOptions(ctx).map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                  </select>
                </Field>
                <Field label="Sub-team">
                  <select name="subteam" defaultValue={r.subteam ?? ""} className={inputCls}>
                    <option value="">—</option>
                    {ctx.settings.subteams.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
              </ActionForm>
            </details>
          )}

          {(approvals ?? []).length > 0 && (
            <div className={`${panel} text-sm`}>
              <h2 className={`font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>Approvals</h2>
              <ul className="mt-2 grid gap-1.5">
                {((approvals ?? []) as { id: string; approver_id: string | null; decision: string; note: string | null; superseded: boolean; signoff: boolean; created_at: string }[]).map((a) => (
                  <li key={a.id} className={a.superseded && a.decision === "approve" ? "line-through opacity-60" : ""}>
                    <b>{{ approve: "Approved", decline: "Declined", send_back: "Sent back", auto: "Auto-approved", overrun_ok: "Approved new total", reviewed: "Reviewed" }[a.decision] ?? a.decision}</b>
                    {a.approver_id ? ` by ${names[a.approver_id] ?? "someone"}` : ""}{a.signoff ? " (Finance)" : ""}
                    <span className={`block text-xs ${faint}`}>{dt(a.created_at)}{a.note ? ` · ${a.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </PurPage>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className={`font-mono text-[0.6rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>{k}</div>
      <div className="text-[color:var(--p-text)]">{children}</div>
    </div>
  );
}
