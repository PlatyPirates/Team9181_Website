import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { loadAccounts, pendingRequests, requireFin } from "@/lib/finance-server";
import { nextSeason, prevSeason, shortDate } from "@/lib/finance";
import { undoImport } from "../actions";
import { ActButton } from "../_components/client";
import ImportWizard from "./ImportWizard";
import { Empty, FinNav, PageHead, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Import · Finances" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const ctx = await requireFin("/portal/finances/import", ["record", "manage_budget"]);
  const sp = await searchParams;
  const sb = await createClient();
  const [accounts, pending, { data: batches }, { data: funders }] = await Promise.all([
    loadAccounts(sb),
    pendingRequests(ctx),
    sb.from("fin_import_batches").select("id, kind, file_name, row_count, created_at").order("created_at", { ascending: false }).limit(20),
    sb.from("funders").select("name").limit(1000),
  ]);
  const opts = (dir: "in" | "out") => ctx.tree.options(dir, { manualOnly: dir === "in" }).map((o) => ({ ...o, path: ctx.tree.label(o.id, true) }));
  const seasons = [nextSeason(ctx.currentSeason), ctx.currentSeason];
  for (let s = ctx.currentSeason; s > "2022-23"; ) { s = prevSeason(s); seasons.push(s); }
  const initial = (["expenses", "income", "statement", "budget"] as const).find((k) => k === sp.type) ?? "statement";
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <PageHead eyebrowText="FIN · Import" title="Import">
        Bring in past seasons from spreadsheets, and this season&apos;s bank statements. Every import can be undone.
      </PageHead>
      <FinNav active="import" can={ctx.can} pending={pending} />
      <section className={`${panel} mt-6`}>
        <ImportWizard
          outCats={opts("out")} inCats={opts("in")}
          funds={ctx.funds.filter((f) => !f.archived_at).map((f) => ({ id: f.id, label: f.name }))}
          accounts={accounts.filter((a) => !a.archived_at).map((a) => ({ id: a.id, label: a.name }))}
          funderNames={(funders ?? []).map((f) => f.name as string)}
          uncatOut={ctx.tree.byKey("out_uncat")?.id ?? ""} uncatIn={ctx.tree.byKey("in_uncat")?.id ?? ""}
          seasons={seasons} startMonth={ctx.settings.season_start_month} initialKind={initial}
          canRecord={ctx.can("record")} canBudget={ctx.can("manage_budget")}
        />
      </section>
      <section className="mt-8">
        <h2 className={sectionTitle}>Past imports</h2>
        {(batches ?? []).length ? (
          <ul className="mt-3 divide-y divide-[color:var(--p-border)] text-sm">
            {(batches ?? []).map((b) => (
              <li key={b.id as string} className="flex flex-wrap items-center gap-3 py-2">
                <span className="font-mono text-xs">{shortDate((b.created_at as string).slice(0, 10), true)}</span>
                <span className="min-w-0 flex-1">{b.file_name as string} <span className={muted}>· {b.kind as string} · {b.row_count as number} rows</span></span>
                {b.kind !== "budget" && ctx.can("record") && <ActButton action={undoImport.bind(null, b.id as string)} label="Undo" confirm={`Yes, delete those ${b.row_count} rows`} />}
              </li>
            ))}
          </ul>
        ) : <div className="mt-3"><Empty>No imports yet.</Empty></div>}
      </section>
    </main>
  );
}
