import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireFin } from "@/lib/finance-server";
import { saveSubscription } from "../actions";
import { SubForm } from "../SubForms";
import { subFormOptions } from "../_data";
import { PageHead, linkCls, panel } from "../../_components/ui";

export const metadata: Metadata = { title: "Add a subscription · Finances" };

export default async function NewSubscription() {
  const ctx = await requireFin("/portal/finances/subscriptions/new", "manage_subscriptions");
  const o = await subFormOptions(ctx, await createClient());
  return (
    <main className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <Link href="/portal/finances/subscriptions" className={`${linkCls} text-sm`}>← Subscriptions & Renewals</Link>
      <PageHead eyebrowText="FIN · Subscriptions" title="Add an existing subscription">
        For something the team already pays for. New ones should be asked for in{" "}
        <Link href="/portal/purchases/new" className={linkCls}>Purchases</Link> so they get approved first.
      </PageHead>
      <div className={`${panel} mt-6`}>
        <SubForm action={saveSubscription.bind(null, null)} o={o} meId={ctx.me.id} submitLabel="Add it" cancelHref="/portal/finances/subscriptions" />
      </div>
    </main>
  );
}
