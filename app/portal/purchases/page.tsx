import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { canApproveAny, loadRequests, myGifts, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { OPEN_STATUSES, money, todayCT, workOrder } from "@/lib/purchases";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { saveAlertPrefs, savePayoutPrefs } from "./actions";
import GiftCard from "./_components/GiftCard";
import { Empty, Field, PageHead, PurNav, RequestCard, btnCta, faint, inputCls, muted, panel, sectionTitle } from "./_components/ui";
import { Tile } from "@/app/portal/finances/_components/ui";

export const metadata: Metadata = { title: "Purchases" };

export default async function PurchasesHome() {
  const ctx = await requirePur("/portal/purchases");
  const sb = await createClient();
  const [mine, waiting, { data: prefs }, { data: payout }, gifts] = await Promise.all([
    loadRequests(sb, ctx.me, { mine: true, limit: 60 }),
    waitingCounts(),
    sb.from("notification_prefs").select("pur_email, pur_push, ntfy_enabled, ntfy_topic").eq("user_id", ctx.me.id).maybeSingle(),
    sb.from("pur_payout_prefs").select("method, handle").eq("user_id", ctx.me.id).maybeSingle(),
    myGifts(sb),
  ]);
  const vendorName = new Map(ctx.vendors.map((v) => [v.id, v.name]));
  const fundName = new Map(ctx.funds.map((f) => [f.id, f.name]));
  const today = todayCT();
  const open = mine.filter((r) => (OPEN_STATUSES as string[]).includes(r.status)).sort(workOrder);
  const done = mine.filter((r) => !(OPEN_STATUSES as string[]).includes(r.status)).slice(0, 12);
  const owed = mine.filter((r) => r.pays === "person" && !r.gift && r.status === "approved").reduce((s, r) => s + Number(r.actual_total ?? r.approved_total ?? 0), 0);
  const approver = canApproveAny(ctx);
  const names = await peopleNames(sb, [ctx.me.id]);

  const tiles = [
    approver && { label: "Waiting for your approval", value: waiting.approvals, href: "/portal/purchases/approvals" },
    ctx.can("order") && { label: "Approved, to order", value: waiting.to_order, href: "/portal/purchases/order" },
    ctx.can("receive") && { label: "On the way", value: waiting.to_receive, href: "/portal/purchases/receiving" },
    ctx.can("pay_out") && { label: "To pay back or record", value: waiting.to_pay, href: "/portal/purchases/reimbursements" },
  ].filter(Boolean) as { label: string; value: number; href: string }[];

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Purchases" title="Purchases"
        actions={ctx.can("submit") ? <Link href="/portal/purchases/new" className={btnCta}>New request</Link> : undefined}>
        Ask for parts and supplies, see where your request is, and get paid back for things you bought.
      </PageHead>
      <PurNav active="home" can={ctx.can} waiting={waiting} />

      {!ctx.can("submit") && (
        <p className={`mt-4 text-sm ${muted}`}>Requests are limited to student leaders and selected students right now. Ask a sub-team lead or a Lead to put in what you need.</p>
      )}

      {tiles.length > 0 && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((t) => (
            <Link key={t.href} href={t.href} className="no-underline"><Tile label={t.label} value={t.value} /></Link>
          ))}
        </div>
      )}

      {gifts && (gifts.total > 0 || gifts.listing) && <GiftCard g={gifts} name={names[ctx.me.id] ?? ""} />}

      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={sectionTitle}>My open requests</h2>
          {owed > 0 && <span className={`text-sm ${muted}`}>The team owes you {money(owed)}</span>}
        </div>
        {open.length ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((r) => (
              <div key={r.id} className="grid gap-1">
                <RequestCard r={r} vendor={r.vendor_id ? vendorName.get(r.vendor_id) : undefined} fund={r.fund_id ? fundName.get(r.fund_id) : null} today={today} />
              </div>
            ))}
          </div>
        ) : <div className="mt-3"><Empty>Nothing open. {ctx.can("submit") ? <Link href="/portal/purchases/new" className="underline">Ask for something</Link> : null}</Empty></div>}
      </section>

      {done.length > 0 && (
        <section className="mt-8">
          <h2 className={sectionTitle}>Recently closed</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {done.map((r) => <RequestCard key={r.id} r={r} vendor={r.vendor_id ? vendorName.get(r.vendor_id) : undefined} today={today} />)}
          </div>
        </section>
      )}

      <section className="mt-10 grid gap-6 lg:grid-cols-2">
        <div className={panel}>
          <h2 className={sectionTitle}>How to pay you back</h2>
          <p className={`mt-1 text-sm ${muted}`}>Only you and whoever pays people back can see this.</p>
          <ActionForm action={savePayoutPrefs} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Method">
              <select name="method" defaultValue={(payout?.method as string) ?? "zelle"} className={inputCls}>
                <option value="zelle">Zelle</option><option value="venmo">Venmo</option><option value="check">Check</option>
              </select>
            </Field>
            <Field label="Zelle phone/email, Venmo @, or mailing name">
              <input name="handle" defaultValue={(payout?.handle as string) ?? ""} maxLength={200} className={inputCls} />
            </Field>
          </ActionForm>
        </div>
        <div className={panel}>
          <h2 className={sectionTitle}>My alerts</h2>
          <p className={`mt-1 text-sm ${muted}`}>Emails and phone pushes when something needs you or your request moves.</p>
          <ActionForm action={saveAlertPrefs} className="mt-3 grid gap-3">
            <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
              <input type="checkbox" name="pur_email" defaultChecked={prefs?.pur_email !== false} /> Email me
            </label>
            <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
              <input type="checkbox" name="pur_push" defaultChecked={prefs ? prefs.pur_push !== false && !!prefs.ntfy_enabled : false} /> Push to my phone (ntfy app)
            </label>
            <Field label="ntfy topic" hint={<>Install the free ntfy app and subscribe to this topic. {prefs?.ntfy_topic ? "Shared with your other alerts." : ""}</>}>
              <input name="ntfy_topic" defaultValue={(prefs?.ntfy_topic as string) ?? `platypirates-${(names[ctx.me.id] ?? "me").toLowerCase().replace(/[^a-z0-9]+/g, "")}-${ctx.me.id.slice(0, 6)}`} maxLength={120} className={inputCls} />
            </Field>
          </ActionForm>
        </div>
      </section>
      <p className={`mt-8 text-xs ${faint}`}>Approved purchases show up in Finances automatically, so budgets and the Sankey stay current.</p>
    </main>
  );
}
