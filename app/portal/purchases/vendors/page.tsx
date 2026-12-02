import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { money, shortDate, todayCT, vendorUrl } from "@/lib/purchases";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { saveVendor } from "../actions";
import { Field, Flag, PageHead, PurNav, faint, inputCls, linkCls, muted, panel, sectionTitle } from "../_components/ui";
import { indentLabel } from "@/lib/finance";

export const metadata: Metadata = { title: "Vendors · Purchases" };

export default async function Vendors({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const ctx = await requirePur("/portal/purchases/vendors");
  const showArchived = (await searchParams).archived === "1";
  const sb = await createClient();
  const [waiting, { data: spend }] = await Promise.all([
    waitingCounts(),
    sb.from("pur_requests").select("vendor_id, est_total, approved_total, actual_total, status").eq("season", ctx.currentSeason)
      .in("status", ["approved", "ordered", "received", "reimbursed"]),
  ]);
  const bySeason = new Map<string, number>();
  for (const r of spend ?? []) {
    const k = r.vendor_id as string;
    bySeason.set(k, (bySeason.get(k) ?? 0) + Number(r.actual_total ?? r.approved_total ?? r.est_total));
  }
  const today = todayCT();
  const list = ctx.vendors.filter((v) => showArchived || !v.archived_at);
  const edit = ctx.can("manage_vendors");

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="BUY · Vendors" title="Vendors">
        One shared list so names match across requests, the ledger and the card statement.
      </PageHead>
      <PurNav active="vendors" can={ctx.can} waiting={waiting} />

      <div className="portal-surface mt-6 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
              <th className="px-3 py-2">Vendor</th><th className="px-3 py-2">Usual category</th><th className="px-3 py-2">Tax exempt</th>
              <th className="px-3 py-2">Ships in</th><th className="px-3 py-2 text-right">This season</th>
            </tr>
          </thead>
          <tbody>
            {list.map((v) => (
              <tr key={v.id} className={`border-b border-[color:var(--p-border)] ${v.archived_at ? "opacity-50" : ""}`}>
                <td className="px-3 py-2">
                  <Link href={`/portal/purchases/vendors/${v.id}`} className={`font-semibold ${linkCls}`}>{v.name}</Link>
                  {v.website && <a href={vendorUrl(v.website)!} target="_blank" rel="noreferrer" className={`ml-2 text-xs ${muted} underline`}>{v.website}</a>}
                </td>
                <td className="px-3 py-2">{v.default_category_id ? ctx.tree.label(v.default_category_id, true) : <span className={faint}>—</span>}</td>
                <td className="px-3 py-2">
                  {v.tax_exempt ? (
                    v.tax_cert_expires && v.tax_cert_expires < today ? <Flag tone="bad">Expired {shortDate(v.tax_cert_expires, true)}</Flag>
                      : <span>Yes{v.tax_cert_path ? "" : <span className={`text-xs ${faint}`}> · no certificate uploaded</span>}{v.tax_cert_expires ? <span className={`text-xs ${faint}`}> · until {shortDate(v.tax_cert_expires, true)}</span> : null}</span>
                  ) : <span className={faint}>No</span>}
                </td>
                <td className="px-3 py-2">{v.ship_days != null ? `${v.ship_days} days` : <span className={faint}>—</span>}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{bySeason.get(v.id) ? money(bySeason.get(v.id)) : <span className={faint}>—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Link href={showArchived ? "?" : "?archived=1"} className={`mt-2 inline-block text-xs ${muted} underline`}>{showArchived ? "Hide archived" : "Show archived"}</Link>

      {edit && (
        <section className={`${panel} mt-8`}>
          <h2 className={sectionTitle}>Add a vendor</h2>
          <ActionForm action={saveVendor.bind(null, null)} resetOnSave submitLabel="Add vendor" className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Name"><input name="name" required maxLength={120} className={inputCls} /></Field>
            <Field label="Website"><input name="website" maxLength={200} className={inputCls} placeholder="example.com" /></Field>
            <Field label="Usual category">
              <select name="default_category_id" className={inputCls}>
                <option value="">—</option>
                {ctx.tree.options("out").map((o) => <option key={o.id} value={o.id}>{indentLabel(o)}</option>)}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]"><input type="checkbox" name="tax_exempt" /> Tax exempt on file</label>
            <Field label="Certificate expires"><input type="date" name="tax_cert_expires" className={inputCls} /></Field>
            <Field label="Ships in (days)"><input name="ship_days" type="number" min={0} max={365} className={inputCls} /></Field>
          </ActionForm>
          <p className={`mt-2 text-xs ${faint}`}>Upload the tax-exempt certificate on the vendor&apos;s page after adding it.</p>
        </section>
      )}
    </main>
  );
}
