import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { formData, requirePur, waitingCounts } from "@/lib/purchases-server";
import { RequestForm } from "../_components/client";
import { PageHead, PurNav } from "../_components/ui";

export const metadata: Metadata = { title: "New request · Purchases" };

export default async function NewRequest() {
  const ctx = await requirePur("/portal/purchases/new", "submit");
  const sb = await createClient();
  const [data, waiting] = await Promise.all([formData(ctx, sb, ctx.currentSeason), waitingCounts()]);
  return (
    <main className="mx-auto max-w-[1000px] px-6 py-10">
      <PageHead eyebrowText="BUY · New request" title="Ask for a purchase">
        One request per vendor. Add every item you need from them, then submit it for approval.
      </PageHead>
      <PurNav active="home" can={ctx.can} waiting={waiting} />
      <div className="mt-6"><RequestForm {...data} /></div>
    </main>
  );
}
