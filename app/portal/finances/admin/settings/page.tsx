import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadAccounts, pendingRequests, requireFin } from "@/lib/finance-server";
import { ACCOUNT_KINDS, money, nextSeason, prevSeason, seasonLabel, shortDate, type Category } from "@/lib/finance";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { addCategory, archiveCategory, deleteCategory, saveAccount, saveFund, saveSettings, updateCategory } from "../actions";
import { ActButton } from "../../_components/client";
import { Field, FinNav, PageHead, faint, inputBase, inputCls, linkCls, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Settings · Finances" };

export default async function Settings() {
  const ctx = await requireFin("/portal/finances/admin/settings", ["settings", "manage_budget"]);
  const sb = await createClient();
  const [accounts, pending, { data: leads }] = await Promise.all([
    loadAccounts(sb),
    pendingRequests(ctx),
    sb.from("profiles").select("id, full_name, username, role").eq("status", "active").in("role", ["lead", "mentor", "student"]).order("full_name"),
  ]);
  const settings = ctx.can("settings");
  const seasons = [nextSeason(ctx.currentSeason), ctx.currentSeason, prevSeason(ctx.currentSeason), prevSeason(prevSeason(ctx.currentSeason))];
  const outOpts = ctx.tree.options("out");

  const CatRow = ({ c, depth }: { c: Category; depth: number }) => {
    const kids = ctx.tree.children(c.id, true);
    const locked = c.is_system || !!c.key?.endsWith("_uncat");
    return (
      <li className={c.archived_at ? "opacity-50" : ""}>
        <div className="flex flex-wrap items-center gap-2 py-1.5" style={{ paddingLeft: depth * 22 }}>
          <ActionForm action={updateCategory.bind(null, c.id)} submitLabel="Save" className="flex flex-wrap items-center gap-2">
            <input type="color" name="color" defaultValue={c.color} className="h-7 w-9 rounded border border-[color:var(--p-border)]" aria-label={`${c.label} colour`} />
            <input name="label" defaultValue={c.label} required maxLength={80} className={`${inputBase} w-52`} aria-label="Name" />
            <input name="sort" type="number" defaultValue={c.sort} className={`${inputBase} w-20`} aria-label="Order" title="Order (smaller comes first)" />
          </ActionForm>
          {c.is_system && <span className={`text-xs ${faint}`}>from another app</span>}
          {!locked && (c.archived_at
            ? <ActButton action={archiveCategory.bind(null, c.id, false)} label="Restore" />
            : <ActButton action={archiveCategory.bind(null, c.id, true)} label="Archive" confirm="Yes, archive" />)}
          {!c.key && !kids.length && <ActButton action={deleteCategory.bind(null, c.id)} label="Delete" confirm="Yes, delete" />}
        </div>
        {(kids.length > 0 || (depth < 2 && !locked)) && (
          <ul>
            {kids.map((k) => <CatRow key={k.id} c={k} depth={depth + 1} />)}
            {depth < 2 && !locked && !c.archived_at && (
              <li style={{ paddingLeft: (depth + 1) * 22 }} className="py-1">
                <ActionForm action={addCategory} resetOnSave submitLabel={`+ Add under ${c.label}`} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="parent_id" value={c.id} />
                  <input name="label" required maxLength={80} placeholder={depth === 0 ? "New category" : "New subcategory"} className={`${inputBase} w-52`} aria-label={`New under ${c.label}`} />
                </ActionForm>
              </li>
            )}
          </ul>
        )}
      </li>
    );
  };

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="FIN · Admin" title="Settings">
        Accounts, restricted funds and categories. Season dates follow <Link className={linkCls} href="/portal/sponsors/admin/settings">Grants &amp; Sponsors settings</Link>.
      </PageHead>
      <FinNav active="settings" can={ctx.can} pending={pending} />

      {settings && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>General</h2>
          <ActionForm action={saveSettings} className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Treasurer" hint="Shown to people with questions about fees and requests.">
              <select name="treasurer_id" defaultValue={ctx.settings.treasurer_id ?? ""} className={inputCls}>
                <option value="">Not set</option>
                {(leads ?? []).map((p) => <option key={p.id as string} value={p.id as string}>{(p.full_name as string) || (p.username as string)}</option>)}
              </select>
            </Field>
            <Field label="Group funders under (% of money in)" hint="When funders are shown one by one on the Sankey, ones smaller than this are grouped.">
              <input name="sankey_min_share" inputMode="decimal" defaultValue={Math.round(ctx.settings.sankey_min_share * 1000) / 10} className={inputCls} />
            </Field>
          </ActionForm>
        </section>
      )}

      {settings && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Accounts</h2>
          <p className={`text-sm ${muted}`}>Where the money sits. Set the opening balance as of the first day of the earliest season you record, so cash on hand adds up. &ldquo;Reconciled through&rdquo; is the last statement date you checked the ledger against.</p>
          <ul className="mt-3 grid gap-3">
            {accounts.map((a) => (
              <li key={a.id} className={`rounded-lg border border-[color:var(--p-border)] p-3 ${a.archived_at ? "opacity-60" : ""}`}>
                <ActionForm action={saveAccount.bind(null, a.id)} className="grid gap-2 sm:grid-cols-5">
                  <input name="name" required defaultValue={a.name} className={`${inputBase} sm:col-span-2`} aria-label="Name" />
                  <select name="kind" defaultValue={a.kind} className={inputBase} aria-label="Kind">{ACCOUNT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
                  <input name="opening_balance" inputMode="decimal" defaultValue={a.opening_balance} className={inputBase} aria-label="Opening balance" title="Opening balance" />
                  <input type="date" name="opening_date" defaultValue={a.opening_date ?? ""} className={inputBase} aria-label="Opening date" title="Opening balance date" />
                  <label className="flex items-center gap-2 text-xs sm:col-span-2">Reconciled through <input type="date" name="reconciled_through" defaultValue={a.reconciled_through ?? ""} className={inputBase} /></label>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="archived" defaultChecked={!!a.archived_at} /> Archived</label>
                </ActionForm>
                <p className={`mt-1 text-xs ${faint}`}>Opening {money(a.opening_balance)}{a.opening_date ? ` on ${shortDate(a.opening_date, true)}` : ""}{a.reconciled_through ? ` · reconciled through ${shortDate(a.reconciled_through, true)}` : ""}</p>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 font-semibold text-[color:var(--p-text)]">Add an account</h3>
          <ActionForm action={saveAccount.bind(null, null)} resetOnSave submitLabel="Add account" className="mt-2 grid gap-2 sm:grid-cols-4">
            <input name="name" required placeholder="e.g. Booster bank checking" className={`${inputBase} sm:col-span-2`} aria-label="Name" />
            <select name="kind" className={inputBase} aria-label="Kind">{ACCOUNT_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select>
            <input name="opening_balance" inputMode="decimal" placeholder="Opening balance" className={inputBase} aria-label="Opening balance" />
            <label className="flex items-center gap-2 text-xs sm:col-span-2">Balance as of <input type="date" name="opening_date" className={inputBase} /></label>
          </ActionForm>
        </section>
      )}

      {(settings || ctx.can("record")) && (
        <section className={`${panel} mt-6`}>
          <h2 className={sectionTitle}>Restricted funds</h2>
          <p className={`text-sm ${muted}`}>
            An awarded grant or sponsorship with spending rules gets its fund automatically. Add one by hand for money set aside for something specific.
          </p>
          <ul className="mt-3 grid gap-3">
            {ctx.funds.map((f) => (
              <li key={f.id} className={`rounded-lg border border-[color:var(--p-border)] p-3 ${f.archived_at ? "opacity-60" : ""}`}>
                <ActionForm action={saveFund.bind(null, f.id)} className="grid gap-2 sm:grid-cols-4">
                  <input name="name" required defaultValue={f.name} className={`${inputBase} sm:col-span-2`} aria-label="Name" />
                  <select name="season" defaultValue={f.season} className={inputBase} aria-label="Season">
                    {Array.from(new Set([f.season, ...seasons])).map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}
                  </select>
                  <label className="flex items-center gap-2 text-xs">Spend by <input type="date" name="spend_by" defaultValue={f.spend_by ?? ""} className={inputBase} /></label>
                  <input name="notes" defaultValue={f.notes ?? ""} placeholder="Spending rules" className={`${inputBase} sm:col-span-4`} aria-label="Spending rules" />
                  <details className="sm:col-span-4">
                    <summary className="cursor-pointer text-xs text-[color:var(--p-accent)]">Allowed categories ({f.allowed_category_ids.length || "any"})</summary>
                    <div className="mt-2 grid gap-1 sm:grid-cols-3">
                      {outOpts.map((o) => (
                        <label key={o.id} className="flex items-center gap-2 text-xs" style={{ paddingLeft: o.depth * 14 }}>
                          <input type="checkbox" name="allowed" value={o.id} defaultChecked={f.allowed_category_ids.includes(o.id)} /> {o.label}
                        </label>
                      ))}
                    </div>
                  </details>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="archived" defaultChecked={!!f.archived_at} /> Archived</label>
                  {f.funding_item_id && <Link className={`${linkCls} text-xs`} href={`/portal/sponsors/items/${f.funding_item_id}`}>Open the award →</Link>}
                </ActionForm>
              </li>
            ))}
          </ul>
          <h3 className="mt-4 font-semibold text-[color:var(--p-text)]">Add a fund</h3>
          <ActionForm action={saveFund.bind(null, null)} resetOnSave submitLabel="Add fund" className="mt-2 grid gap-2 sm:grid-cols-4">
            <input name="name" required placeholder="e.g. Trailer savings" className={`${inputBase} sm:col-span-2`} aria-label="Name" />
            <select name="season" defaultValue={ctx.currentSeason} className={inputBase} aria-label="Season">{seasons.map((s) => <option key={s} value={s}>{seasonLabel(s)}</option>)}</select>
            <input type="date" name="spend_by" className={inputBase} aria-label="Spend by" />
          </ActionForm>
        </section>
      )}

      <section id="categories" className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Categories</h2>
        <p className={`text-sm ${muted}`}>
          Up to three levels: group, category, subcategory. The Sankey shows groups and opens a group with a click; the budget and ledger use every level.
          Archive a category to hide it without losing history. The &ldquo;Order&rdquo; number sets where it sits (smaller first).
        </p>
        {(["out", "in"] as const).map((dir) => (
          <div key={dir} className="mt-5">
            <h3 className="font-semibold text-[color:var(--p-text)]">{dir === "out" ? "Spending" : "Money in"}</h3>
            <ul className="mt-1">{ctx.tree.roots(dir, true).map((c) => <CatRow key={c.id} c={c} depth={0} />)}</ul>
            <ActionForm action={addCategory} resetOnSave submitLabel="+ Add group" className="mt-2 flex flex-wrap items-center gap-2">
              <input type="hidden" name="direction" value={dir} />
              <input type="color" name="color" defaultValue="#6b7280" className="h-7 w-9 rounded border border-[color:var(--p-border)]" aria-label="Colour" />
              <input name="label" required maxLength={80} placeholder={dir === "out" ? "e.g. Scholarships" : "e.g. Raffles"} className={`${inputBase} w-52`} aria-label="New group" />
            </ActionForm>
          </div>
        ))}
      </section>
    </main>
  );
}
