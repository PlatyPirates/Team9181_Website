import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadLines, loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { money, ref, shortDate, todayCT, vendorUrl, workOrder, type PurRequest } from "@/lib/purchases";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { recordOrder } from "../actions";
import { OrderPicker } from "../_components/client";
import { Empty, Field, Flag, PageHead, PriorityChip, PurNav, faint, inputCls, linkCls, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "To order · Purchases" };

const daysFromNow = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

export default async function ToOrder({ searchParams }: { searchParams: Promise<{ vendor?: string }> }) {
  const ctx = await requirePur("/portal/purchases/order", "order");
  const sp = await searchParams;
  const sb = await createClient();
  const [all, waiting] = await Promise.all([loadRequests(sb, ctx.me, { status: ["approved"] }), waitingCounts()]);
  const rows = all.filter((r) => r.pays === "team").sort(workOrder);
  const [names, lines] = await Promise.all([peopleNames(sb, rows.map((r) => r.requested_by)), loadLines(sb, rows.map((r) => r.id))]);
  const groups = new Map<string, PurRequest[]>();
  for (const r of rows) groups.set(r.vendor_id ?? "none", [...(groups.get(r.vendor_id ?? "none") ?? []), r]);
  const order = Array.from(groups.entries()).sort(([a], [b]) => (a === sp.vendor ? -1 : b === sp.vendor ? 1 : 0));
  const methods = ctx.methods.filter((m) => !m.archived_at && (!m.holder_ids.length || m.holder_ids.includes(ctx.me.id) || ctx.can("settings")));
  const today = todayCT();

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · To order" title="To order">
        Approved purchases grouped by vendor. Tick the ones going on one order, place it on the vendor&apos;s site, then record it here with the real totals.
      </PageHead>
      <PurNav active="order" can={ctx.can} waiting={waiting} />
      {!methods.length && <p className={`${panel} mt-4 text-sm`}>No payment method is set up for you. A Lead can add card holders in Settings.</p>}
      {order.length ? (
        <div className="mt-6 grid gap-6">
          {order.map(([vid, list]) => {
            const v = ctx.vendors.find((x) => x.id === vid);
            const vLines = lines.filter((l) => list.some((r) => r.id === l.request_id));
            const pref = v?.preferred_method_id && methods.some((m) => m.id === v.preferred_method_id) ? v.preferred_method_id : methods[0]?.id;
            return (
              <section key={vid} className={panel} id={`v-${vid}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={sectionTitle}>{v?.name ?? "No vendor"}</h2>
                  <span className={`text-sm ${muted}`}>
                    {v?.website && <a href={vendorUrl(v.website)!} target="_blank" rel="noreferrer" className={linkCls}>{v.website}</a>}
                    {v?.tax_exempt && <> · <Flag tone="info">Tax exempt</Flag></>}
                    {v?.account_owner && <> · account: {v.account_owner}</>}
                  </span>
                </div>
                <ul className="mt-3 grid gap-2 text-sm">
                  {list.map((r) => (
                    <li key={r.id}>
                      <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>{" "}
                      <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link>{" "}
                      <PriorityChip p={r.priority} />
                      <span className={muted}> · {names[r.requested_by ?? ""]}{r.needed_by ? ` · needed ${shortDate(r.needed_by)}` : ""}</span>
                      <ul className={`ml-4 mt-0.5 text-xs ${muted}`}>
                        {vLines.filter((l) => l.request_id === r.id).map((l) => (
                          <li key={l.id}>
                            {l.qty} × {l.url ? <a href={l.url} target="_blank" rel="noreferrer" className={linkCls}>{l.name}</a> : l.name}
                            {l.part_no ? ` (${l.part_no})` : ""} · {money(l.unit_price)}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
                {methods.length > 0 && (
                  <details className="mt-4" open={vid === sp.vendor}>
                    <summary className={`cursor-pointer text-sm font-semibold ${linkCls}`}>Record the order</summary>
                    <ActionForm action={recordOrder} submitLabel="Record order" className="mt-3 grid gap-3 sm:grid-cols-3">
                      <div className="sm:col-span-3">
                        <OrderPicker requests={list.map((r) => ({ id: r.id, label: `${ref(r.num)} ${r.title}`, total: Number(r.approved_total ?? r.est_total) }))} />
                      </div>
                      <Field label="Paid with">
                        <select name="method_id" defaultValue={pref} className={inputCls}>
                          {methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </Field>
                      <Field label="Placed on"><input type="date" name="placed_on" defaultValue={today} className={inputCls} /></Field>
                      <Field label="Order #"><input name="order_no" maxLength={80} className={inputCls} /></Field>
                      <Field label="Items subtotal"><input name="subtotal" required inputMode="decimal" className={inputCls} placeholder="0.00" /></Field>
                      <Field label="Shipping"><input name="shipping" inputMode="decimal" className={inputCls} placeholder="0.00" /></Field>
                      <Field label="Tax" hint={v?.tax_exempt ? "Exempt: should be $0" : undefined}><input name="tax" inputMode="decimal" className={inputCls} placeholder="0.00" /></Field>
                      <Field label="Discount"><input name="discount" inputMode="decimal" className={inputCls} placeholder="0.00" /></Field>
                      <Field label="PO # (school orders)"><input name="po_no" maxLength={80} className={inputCls} /></Field>
                      <Field label="Expected"><input type="date" name="expected_on" defaultValue={v?.ship_days != null ? daysFromNow(v.ship_days) : ""} className={inputCls} /></Field>
                      <Field label="Tracking numbers or links" wide><textarea name="tracking" rows={1} maxLength={4000} className={inputCls} placeholder="Can be added later" /></Field>
                      <Field label="Notes"><input name="notes" maxLength={1000} className={inputCls} /></Field>
                    </ActionForm>
                    <p className={`mt-2 text-xs ${faint}`}>Upload the invoice or receipt on the purchase page after recording. If the real total is more than {ctx.settings.overrun_pct}% and {money(ctx.settings.overrun_abs)} over what was approved, an approver gets asked to OK the difference.</p>
                  </details>
                )}
              </section>
            );
          })}
        </div>
      ) : <div className="mt-6"><Empty>Nothing approved is waiting to be ordered.</Empty></div>}
    </main>
  );
}
