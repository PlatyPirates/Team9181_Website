import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { pendingRequests, peopleNames, requireFin } from "@/lib/finance-server";
import { money2, shortDate, todayCT } from "@/lib/finance";
import { ref } from "@/lib/purchases";
import PhoneNote from "@/components/portal/PhoneNote";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import {
  DUE_STYLE, KIND_LABEL, cycleLabel, cycleUnit, dueState, inDays, perMonth, perYear, type Subscription,
} from "@/lib/subscriptions";
import { saveSubAlerts } from "./actions";
import { PriceAsk } from "./PriceAsk";
import { loadSubs, subsNeedingAttention } from "./_data";
import {
  Empty, FinNav, PageHead, StatusPill, Tile, btnCta, faint, linkCls, muted, panel, sectionTitle,
} from "../_components/ui";

export const metadata: Metadata = { title: "Subscriptions & Renewals · Finances" };

type SP = { show?: string; kind?: string };

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requireFin("/portal/finances/subscriptions");
  const sp = await searchParams;
  const sb = await createClient();
  const manage = ctx.can("manage_subscriptions");
  const [all, pending, due, { data: prefs }] = await Promise.all([
    loadSubs(sb),
    pendingRequests(ctx),
    subsNeedingAttention(ctx, sb),
    sb.from("notification_prefs").select("sub_email, sub_push, ntfy_enabled, ntfy_topic").eq("user_id", ctx.me.id).maybeSingle(),
  ]);
  const today = todayCT();
  const show = sp.show === "cancelled" ? "cancelled" : sp.show === "all" ? "all" : "active";
  const kind = sp.kind === "subscription" || sp.kind === "renewal" ? sp.kind : null;
  const active = all.filter((s) => s.status === "active");
  const list = all
    .filter((s) => (show === "all" ? true : s.status === show))
    .filter((s) => !kind || s.kind === kind);

  const purIds = all.flatMap((s) => [s.purchase_id, s.price_ask_from]).filter(Boolean) as string[];
  const [names, { data: purs }, { data: vendors }, { data: waiting }] = await Promise.all([
    peopleNames(sb, all.map((s) => s.owner_id)),
    purIds.length ? sb.from("pur_requests").select("id, num").in("id", purIds) : Promise.resolve({ data: [] }),
    sb.from("pur_vendors").select("id, name"),
    // New ones asked for in Purchases that aren't approved yet.
    sb.from("pur_requests").select("id, num, title, recurring, status, est_total").neq("recurring", "none").in("status", ["submitted"]).order("created_at"),
  ]);
  const purNum = new Map(((purs ?? []) as { id: string; num: number }[]).map((p) => [p.id, p.num]));
  const vendorName = new Map(((vendors ?? []) as { id: string; name: string }[]).map((v) => [v.id, v.name]));
  const vendorOf = (s: Subscription) => (s.vendor_id ? vendorName.get(s.vendor_id) : s.vendor) ?? "";

  const monthly = active.reduce((t, s) => t + perMonth(s), 0);
  const yearly = active.reduce((t, s) => t + perYear(s), 0);
  const in30 = active.filter((s) => s.next_due && s.next_due >= today && s.next_due <= addDays(today, 30));
  const in30Cost = in30.reduce((t, s) => t + Number(s.amount), 0);
  const attention = active
    .map((s) => ({ s, d: dueState(s, today) }))
    .filter((x) => ["lapsed", "due_today", "soon"].includes(x.d.state))
    .sort((a, b) => (a.s.next_due ?? "").localeCompare(b.s.next_due ?? ""));

  const asks = active.filter((s) => s.price_ask != null);

  const tab = (key: string, label: string) => {
    const on = show === key;
    const q = new URLSearchParams({ ...(key !== "active" ? { show: key } : {}), ...(kind ? { kind } : {}) }).toString();
    return <Link href={`/portal/finances/subscriptions${q ? `?${q}` : ""}`} aria-current={on ? "page" : undefined}
      className={`rounded px-2.5 py-1 text-xs font-semibold ${on ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)]"}`}>{label}</Link>;
  };
  const kindTab = (key: string | null, label: string) => {
    const on = kind === key;
    const q = new URLSearchParams({ ...(show !== "active" ? { show } : {}), ...(key ? { kind: key } : {}) }).toString();
    return <Link href={`/portal/finances/subscriptions${q ? `?${q}` : ""}`} aria-current={on ? "page" : undefined}
      className={`rounded px-2.5 py-1 text-xs font-semibold ${on ? "bg-[color:var(--p-hint-bg)] text-[color:var(--p-text)]" : `${muted} hover:bg-[color:var(--p-hint-bg)]`}`}>{label}</Link>;
  };

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-10 sm:px-6">
      <PageHead eyebrowText="FIN · Subscriptions" title="Subscriptions & Renewals"
        actions={manage ? <Link href="/portal/finances/subscriptions/new" className={`${btnCta} w-full text-center sm:w-auto`}>+ Add an existing one</Link> : null}>
        Everything the team pays for on repeat (software plans, the website domain, licenses, memberships) and when each one renews.
        New ones are asked for in <Link href="/portal/purchases/new" className={linkCls}>Purchases</Link> and show up here once approved.
      </PageHead>
      <FinNav active="subscriptions" can={ctx.can} pending={pending} subsDue={due} />

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Active" value={active.length} sub={`${active.filter((s) => s.kind === "subscription").length} subscriptions · ${active.filter((s) => s.kind === "renewal").length} renewals`} />
        <Tile label="Per month" value={money2(monthly)} sub="Yearly ones spread over 12 months" />
        <Tile label="Per year" value={money2(yearly)} />
        <Tile label="Next 30 days" value={money2(in30Cost)} sub={`${in30.length} renewal${in30.length === 1 ? "" : "s"} coming up`} />
      </section>

      {asks.length > 0 && (
        <section className={`${panel} mt-6 border-2 !border-[color:var(--p-cta-bg)]`}>
          <h2 className={sectionTitle}>Price changed in Purchases</h2>
          <ul className="mt-2 divide-y divide-[color:var(--p-border)]">
            {asks.map((s) => <li key={s.id} className="py-2"><PriceAsk s={s} num={purNum.get(s.price_ask_from ?? "")} manage={manage} link /></li>)}
          </ul>
        </section>
      )}

      {attention.length > 0 && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Needs attention</h2>
          <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
            {attention.map(({ s, d }) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <StatusPill label={DUE_STYLE[d.state].label} color={DUE_STYLE[d.state].color} />
                <Link href={`/portal/finances/subscriptions/${s.id}`} className={`${linkCls} min-w-0 flex-1 font-semibold`}>{s.name}</Link>
                <span className={muted}>
                  {s.auto_renew ? "Auto-renews" : s.kind === "renewal" ? "Expires" : "Due"} {shortDate(s.next_due, true)} ({inDays(d.days)})
                </span>
                <span className="font-mono tabular-nums">{money2(s.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!!waiting?.length && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Waiting for approval in Purchases</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {(waiting as { id: string; num: number; title: string; recurring: string; est_total: number }[]).map((r) => (
              <li key={r.id} className="flex flex-wrap gap-2">
                <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{ref(r.num)} {r.title}</Link>
                <span className={faint}>{KIND_LABEL[r.recurring]} · {money2(Number(r.est_total))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={sectionTitle}>All</h2>
          <div className="flex flex-wrap gap-1">
            {tab("active", "Active")}{tab("cancelled", "Cancelled")}{tab("all", "All")}
            <span className="mx-1 w-px bg-[color:var(--p-border)]" aria-hidden />
            {kindTab(null, "Both")}{kindTab("subscription", "Subscriptions")}{kindTab("renewal", "Renewals")}
          </div>
        </div>
        {!list.length ? (
          <div className="mt-3"><Empty>
            {all.length ? "Nothing matches." : manage
              ? <>Nothing here yet. Add the ones the team already pays for (for example the Claude plan and the website domain) with <b>Add an existing one</b>.</>
              : "Nothing here yet."}
          </Empty></div>
        ) : (
          <ul className="mt-3 grid gap-2">
            {list.map((s) => {
              const d = dueState(s, today);
              const st = DUE_STYLE[d.state];
              const num = s.purchase_id ? purNum.get(s.purchase_id) : undefined;
              return (
                <li key={s.id} className={`${panel} grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/portal/finances/subscriptions/${s.id}`} className={`${linkCls} font-semibold`}>{s.name}</Link>
                      <StatusPill label={st.label} color={st.color} />
                      {s.price_ask != null && <StatusPill label={`New price? ${money2(s.price_ask)}`} color="#b45309" />}
                      <span className={`text-xs ${faint}`}>{KIND_LABEL[s.kind]}{vendorOf(s) ? ` · ${vendorOf(s)}` : ""}</span>
                    </div>
                    <div className={`mt-0.5 text-xs ${muted}`}>
                      {cycleLabel(s.cycle_months)}
                      {s.status === "active" && s.next_due ? ` · ${s.auto_renew ? "auto-renews" : s.kind === "renewal" ? "expires" : "due"} ${shortDate(s.next_due, true)} (${inDays(d.days)})` : ""}
                      {s.status === "cancelled" && s.ends_on ? ` · works until ${shortDate(s.ends_on, true)}` : ""}
                      {s.owner_id ? ` · ${names[s.owner_id] ?? "owner"}` : ""}
                      {num != null ? <> · from <Link href={`/portal/purchases/${s.purchase_id}`} className={linkCls}>{ref(num)}</Link></> : " · set up in Finances"}
                    </div>
                  </div>
                  <div className="font-mono text-sm tabular-nums sm:text-right">
                    {money2(s.amount)}<span className={faint}>/{cycleUnit(s.cycle_months)}</span>
                    {s.cycle_months !== 1 && <div className={`text-xs ${faint}`}>≈ {money2(perMonth(s))}/mo</div>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={`${panel} mt-8 max-w-xl`}>
        <h2 className={sectionTitle}>My alerts</h2>
        <p className={`mt-1 text-sm ${muted}`}>
          A reminder before something renews or expires, sent to its owner{manage ? " and to everyone who manages subscriptions (you)" : ""}.
        </p>
        <ActionForm action={saveSubAlerts} className="mt-3 grid gap-3">
          <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
            <input type="checkbox" name="sub_email" defaultChecked={prefs?.sub_email !== false} /> Email me
          </label>
          <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]">
            <input type="checkbox" name="sub_push" defaultChecked={prefs?.sub_push !== false} /> Push to my phone
          </label>
          <PhoneNote ready={!!(prefs?.ntfy_enabled && prefs?.ntfy_topic)} />
        </ActionForm>
      </section>
      {manage && <p className={`mt-6 text-xs ${faint}`}>Tip: to renew through the normal approval flow, open a subscription and use <b>Request the renewal in Purchases</b>.</p>}
    </main>
  );
}

function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
