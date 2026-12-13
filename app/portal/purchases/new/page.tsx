import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { formData, requirePur, waitingCounts } from "@/lib/purchases-server";
import { shortDate } from "@/lib/purchases";
import { cycleLabel } from "@/lib/subscriptions";
import { RequestForm } from "../_components/client";
import { PageHead, PurNav } from "../_components/ui";

export const metadata: Metadata = { title: "New request · Purchases" };

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ renews?: string }> }) {
  const ctx = await requirePur("/portal/purchases/new", "submit");
  const sp = await searchParams;
  const sb = await createClient();
  const [data, waiting] = await Promise.all([formData(ctx, sb, ctx.currentSeason), waitingCounts()]);
  // "Request the renewal in Purchases" from a subscription: start from its details.
  const s = sp.renews ? data.subs.find((x) => x.id === sp.renews) : undefined;
  const prefill = s ? {
    title: `${s.name} renewal`.slice(0, 160), vendor_id: s.vendor_id, category_id: s.category_id, fund_id: s.fund_id,
    recurring: s.kind, sub_renews: s.id, sub_cycle_months: s.cycle_months, sub_auto_renew: s.auto_renew, sub_owner: s.owner_id,
    sub_remind_days: s.remind_days, sub_account: s.account_login, sub_manage_url: s.manage_url,
    reason: `Renew ${s.name} (${cycleLabel(s.cycle_months).toLowerCase()})${s.next_due ? `, current date ${shortDate(s.next_due, true)}` : ""}.`,
  } : undefined;
  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · New request" title={s ? `Renew: ${s.name}` : "Ask for a purchase"}>
        One request per vendor. Add every item you need from them, then submit it for approval.
        Subscriptions and things that need renewing (software plans, the domain, licenses) go through here too.
      </PageHead>
      <PurNav active="home" can={ctx.can} waiting={waiting} />
      <div className="mt-6"><RequestForm {...data} prefill={prefill} prefillLines={s ? [{ name: s.name, unit_price: s.amount }] : undefined} /></div>
    </main>
  );
}
