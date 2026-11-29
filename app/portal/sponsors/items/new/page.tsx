import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireFunding } from "@/lib/funding-server";
import { nextSeason, seasonLabel } from "@/lib/funding";
import { PageHead, card } from "../../_components/ui";
import NewItemForm from "./NewItemForm";

export const metadata: Metadata = { title: "New opportunity · Grants & Sponsors" };

export default async function NewItemPage({ searchParams }: { searchParams: Promise<{ funder?: string }> }) {
  const ctx = await requireFunding("/portal/sponsors/items/new");
  if (!ctx.can("create") && !ctx.can("suggest")) redirect("/portal/sponsors");
  const sb = await createClient();
  const { data: funders } = await sb.from("funders").select("id, name").is("archived_at", null).order("name");
  const sp = await searchParams;
  const seasons = [ctx.currentSeason, nextSeason(ctx.currentSeason)];
  const suggestOnly = !ctx.can("create");
  return (
    <main className="mx-auto max-w-[900px] px-6 py-10">
      <Link href="/portal/sponsors/items" className="mb-6 inline-block font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)]">← Opportunities</Link>
      <PageHead eyebrowText="GRN · Grants & Sponsors" title={suggestOnly ? "Suggest a prospect" : "New opportunity"}>
        {suggestOnly
          ? "Found a grant or a company that might sponsor us? Add what you know. A Lead will look at it and turn it into a real record."
          : "Start with the basics. The checklist for its kind is added for you, and everything else lives on the record's page."}
      </PageHead>
      <div className={`${card} mt-6 p-6`}>
        <NewItemForm
          funders={(funders ?? []).map((f) => ({ id: f.id as string, name: f.name as string }))}
          seasons={seasons.map((s) => ({ value: s, label: seasonLabel(s) }))}
          statuses={suggestOnly ? [] : ctx.statuses.filter((s) => s.key !== "suggested" && (s.grp === "pipeline" || s.grp === "progress" || s.grp === "won")).map((s) => ({ key: s.key, label: s.label }))}
          amounts={ctx.can("view_amounts")}
          defaultFunder={sp.funder ?? ""}
        />
      </div>
    </main>
  );
}
