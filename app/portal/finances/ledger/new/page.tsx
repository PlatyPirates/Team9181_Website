import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requireFin } from "@/lib/finance-server";
import { saveExpense, saveIncome } from "../../actions";
import { EntryForm } from "../../_components/client";
import { formOptions } from "../../_components/options";
import { PageHead, linkCls, panel } from "../../_components/ui";

export const metadata: Metadata = { title: "New entry · Finances" };

export default async function NewEntry({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const ctx = await requireFin("/portal/finances/ledger/new", "record");
  const kind = (await searchParams).kind === "income" ? "income" : "expense";
  const o = await formOptions(ctx, await createClient(), { members: kind === "expense" });
  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <Link href="/portal/finances/ledger" className={`${linkCls} text-sm`}>← Ledger</Link>
      <PageHead eyebrowText="FIN · Ledger" title={kind === "income" ? "Money in" : "Expense"}>
        {kind === "income"
          ? "Fundraisers, donations, school support and other money in. Grants and sponsorships go in Grants & Sponsors, and fees on the Fees tab, so they aren't counted twice."
          : "Something the team paid for, or someone paid for and gets paid back."}
      </PageHead>
      <div className={`${panel} mt-6`}>
        <EntryForm kind={kind} action={kind === "income" ? saveIncome.bind(null, null) : saveExpense.bind(null, null)}
          categories={kind === "income" ? o.inc : o.out} funds={o.funds} accounts={o.accounts} members={o.members}
          done="/portal/finances/ledger" submitLabel={kind === "income" ? "Save money in" : "Save expense"} />
      </div>
    </main>
  );
}
