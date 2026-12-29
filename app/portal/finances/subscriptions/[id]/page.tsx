import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { peopleNames, requireFin } from "@/lib/finance-server";
import { money2, shortDate, todayCT } from "@/lib/finance";
import { ref } from "@/lib/purchases";
import {
  DUE_STYLE, EVENT_LABEL, KIND_LABEL, SUB_COLS, readSub, cycleLabel, cycleUnit, dueState, inDays, perMonth, remindLabel, type SubEvent, type Subscription,
} from "@/lib/subscriptions";
import { ActButton } from "@/app/portal/purchases/_components/client";
import { cancelSubscription, deleteSubscription, reactivateSubscription, renewSubscription, saveSubscription } from "../actions";
import { CancelForm, RenewForm, SubForm } from "../SubForms";
import { subFormOptions } from "../_data";
import { PriceAsk } from "../PriceAsk";
import { PageHead, StatusPill, btnGhost, faint, linkCls, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Subscription · Finances" };

const dt = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

export default async function SubscriptionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireFin(`/portal/finances/subscriptions/${id}`);
  const sb = await createClient();
  const { data } = await sb.from("fin_subscriptions").select(SUB_COLS).eq("id", id).maybeSingle();
  if (!data) {
    if (!ctx.can("view_detail") && !ctx.can("manage_subscriptions")) redirect("/portal/finances");
    notFound();
  }
  const s = readSub(data as Subscription);
  const manage = ctx.can("manage_subscriptions");
  const editing = manage && sp.edit === "1";

  const [{ data: events }, opts, { data: vendor }, { data: method }, { data: logins }] = await Promise.all([
    sb.from("fin_subscription_events").select("*").eq("sub_id", id).order("at", { ascending: false }).limit(50),
    manage ? subFormOptions(ctx, sb) : Promise.resolve(null),
    s.vendor_id ? sb.from("pur_vendors").select("name, website").eq("id", s.vendor_id).maybeSingle() : Promise.resolve({ data: null }),
    s.method_id ? sb.from("pur_methods").select("name").eq("id", s.method_id).maybeSingle() : Promise.resolve({ data: null }),
    sb.rpc("cred_for_sub", { p_sub: id }), // accounts in Team Credentials this person can open; none before 0110
  ]);
  const evs = (events ?? []) as SubEvent[];
  const purIds = [s.purchase_id, s.price_ask_from, ...evs.map((e) => e.purchase_id)].filter(Boolean) as string[];
  const [names, { data: purs }] = await Promise.all([
    peopleNames(sb, [s.owner_id, s.created_by, ...evs.map((e) => e.actor_id)]),
    purIds.length ? sb.from("pur_requests").select("id, num").in("id", purIds) : Promise.resolve({ data: [] }),
  ]);
  const purNum = new Map(((purs ?? []) as { id: string; num: number }[]).map((p) => [p.id, p.num]));
  const today = todayCT();
  const d = dueState(s, today);
  const st = DUE_STYLE[d.state];
  const category = s.category_id ? ctx.tree.path(s.category_id).map((c) => c.label).join(" › ") : null;
  const fund = s.fund_id ? ctx.funds.find((f) => f.id === s.fund_id) : null;
  const vendorName = (vendor?.name as string) ?? s.vendor;

  const row = (label: string, value: React.ReactNode) => value ? (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className={muted}>{label}</dt><dd className="min-w-0 break-words text-[color:var(--p-text)]">{value}</dd>
    </div>
  ) : null;

  return (
    <main className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
      <Link href="/portal/finances/subscriptions" className={`${linkCls} text-sm`}>← Subscriptions & Renewals</Link>
      <PageHead eyebrowText={`FIN · ${KIND_LABEL[s.kind]}`} title={s.name}
        actions={manage && !editing ? <Link href={`/portal/finances/subscriptions/${id}?edit=1`} className={btnGhost}>Edit</Link> : undefined}>
        <span className="flex flex-wrap items-center gap-3">
          <StatusPill label={st.label} color={st.color} />
          <span className="font-mono text-lg font-bold tabular-nums text-[color:var(--p-text)]">{money2(s.amount)}<span className={`text-sm ${faint}`}>/{cycleUnit(s.cycle_months)}</span></span>
          {s.status === "active" && s.next_due && (
            <span className={muted}>{s.auto_renew ? "Auto-renews" : s.kind === "renewal" ? "Expires" : "Due"} {shortDate(s.next_due, true)} ({inDays(d.days)})</span>
          )}
        </span>
      </PageHead>

      {s.price_ask != null && !editing && (
        <section className={`${panel} mt-6 border-2 !border-[color:var(--p-cta-bg)]`}>
          <h2 className={sectionTitle}>Price changed in Purchases</h2>
          <div className="mt-2"><PriceAsk s={s} num={purNum.get(s.price_ask_from ?? "")} manage={manage} /></div>
        </section>
      )}

      {editing && opts ? (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Edit</h2>
          <div className="mt-3">
            <SubForm action={saveSubscription.bind(null, id)} sub={s} o={opts} meId={ctx.me.id} submitLabel="Save changes" cancelHref={`/portal/finances/subscriptions/${id}`} />
          </div>
        </section>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="grid min-w-0 content-start gap-6">
            {manage && s.status === "active" && (
              <section className={`${panel} border-2 !border-[color:var(--p-cta-bg)]`}>
                <h2 className={sectionTitle}>{s.auto_renew ? "Renewed?" : "Renew it"}</h2>
                <p className={`mt-1 text-sm ${muted}`}>
                  {s.auto_renew
                    ? "It renews by itself and the date rolls forward automatically. Use this to record the charge in the Ledger or if the price changed."
                    : "Once it's paid, mark it renewed to move the date forward."}
                  {" "}Or ask for it through the normal approval flow:{" "}
                  <Link href={`/portal/purchases/new?renews=${id}`} className={linkCls}>Request the renewal in Purchases</Link>.
                </p>
                <div className="mt-3">
                  <RenewForm action={renewSubscription.bind(null, id)} sub={s} canRecord={ctx.can("record")} categories={opts?.categories ?? []} />
                </div>
              </section>
            )}

            <section className={panel}>
              <h2 className={sectionTitle}>History</h2>
              {!evs.length ? <p className={`mt-2 text-sm ${faint}`}>Nothing yet.</p> : (
                <ol className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                  {evs.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                      <span className="font-mono text-xs">{dt(e.at)}</span>
                      <b>{EVENT_LABEL[e.kind] ?? e.kind}</b>
                      {e.amount != null && e.kind !== "price_kept" && <span className="font-mono tabular-nums">{money2(Number(e.amount))}</span>}
                      {e.due_after && <span className={muted}>{e.due_before ? `${shortDate(e.due_before, true)} → ` : "next "}{shortDate(e.due_after, true)}</span>}
                      {e.purchase_id && purNum.has(e.purchase_id) && <Link href={`/portal/purchases/${e.purchase_id}`} className={linkCls}>{ref(purNum.get(e.purchase_id)!)}</Link>}
                      {e.expense_id && <Link href={`/portal/finances/ledger/expense/${e.expense_id}`} className={linkCls}>in Ledger</Link>}
                      {e.note && <span className={`${faint} w-full`}>{e.note}</span>}
                      {e.actor_id && <span className={`text-xs ${faint}`}>{names[e.actor_id]}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <aside className="grid min-w-0 content-start gap-6">
            <section className={panel}>
              <h2 className={sectionTitle}>Details</h2>
              <dl className="mt-2 divide-y divide-[color:var(--p-border)]">
                {row("Kind", KIND_LABEL[s.kind])}
                {row("Vendor", vendorName ? (vendor?.website ? <a href={/^https?:/.test(vendor.website as string) ? vendor.website as string : `https://${vendor.website}`} target="_blank" rel="noreferrer" className={linkCls}>{vendorName}</a> : vendorName) : null)}
                {row("Billing", `${cycleLabel(s.cycle_months)}${s.cycle_months !== 1 ? ` (≈ ${money2(perMonth(s))}/mo)` : ""}`)}
                {row("Renews itself", s.auto_renew ? "Yes" : "No, someone renews it")}
                {row("Owner", s.owner_id ? names[s.owner_id] ?? "—" : "Nobody in particular")}
                {row("Reminder", remindLabel(s.remind_days))}
                {row("Account", s.account_login)}
                {row("Sign in with", (logins as { id: string; title: string }[] | null)?.length
                  ? (logins as { id: string; title: string }[]).map((l) => <Link key={l.id} href={`/portal/credentials?open=${l.id}`} className={`${linkCls} block`}>{l.title} in Team Credentials</Link>) : null)}
                {row("Manage", s.manage_url ? <a href={s.manage_url} target="_blank" rel="noreferrer" className={linkCls}>Open account page ↗</a> : null)}
                {row("Paid with", (method?.name as string) ?? null)}
                {row("Category", category)}
                {row("Paid from", fund ? fund.name : s.fund_id ? "Restricted fund" : "General")}
                {row("Started", s.started_on ? shortDate(s.started_on, true) : null)}
                {row("Came from", s.purchase_id && purNum.has(s.purchase_id)
                  ? <Link href={`/portal/purchases/${s.purchase_id}`} className={linkCls}>{ref(purNum.get(s.purchase_id)!)} in Purchases</Link>
                  : `Set up in Finances${s.created_by && names[s.created_by] ? ` by ${names[s.created_by]}` : ""}`)}
                {row("Ends", s.status === "cancelled" ? (s.ends_on ? shortDate(s.ends_on, true) : "Cancelled") : null)}
              </dl>
              {s.notes && <p className={`mt-3 whitespace-pre-line text-sm ${muted}`}>{s.notes}</p>}
            </section>

            {manage && (
              <section className={panel}>
                {s.status === "active" ? (
                  <>
                    <p className={`mb-2 text-xs ${faint}`}>This only marks it here. Cancel it with the vendor too{s.manage_url ? " (link above)" : ""}.</p>
                    <CancelForm action={cancelSubscription.bind(null, id)} />
                  </>
                ) : (
                  <ActButton action={reactivateSubscription.bind(null, id)} label="Make it active again" />
                )}
                <div className="mt-4 border-t border-[color:var(--p-border)] pt-3">
                  <ActButton action={deleteSubscription.bind(null, id)} label="Delete" confirm="Delete for good (history too)" after="/portal/finances/subscriptions" />
                  <p className={`mt-1 text-xs ${faint}`}>Only for mistakes. Cancel keeps the history.</p>
                </div>
              </section>
            )}
          </aside>
        </div>
      )}
    </main>
  );
}
