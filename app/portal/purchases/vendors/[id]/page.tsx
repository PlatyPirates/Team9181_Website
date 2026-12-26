import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { appFileUrls } from "@/lib/app-files";
import { loadRequests, peopleNames, requirePur, waitingCounts } from "@/lib/purchases-server";
import { OPEN_STATUSES, money, ref, seasonLabel, shortDate, vendorUrl, type VendorItem } from "@/lib/purchases";
import { indentLabel } from "@/lib/finance";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { mergeVendor, saveVendor, setVendorCert } from "../../actions";
import { CertUpload } from "../../_components/client";
import { Field, PageHead, PurNav, StatusChip, faint, inputCls, linkCls, muted, panel, sectionTitle } from "../../_components/ui";

export const metadata: Metadata = { title: "Vendor · Purchases" };

export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePur(`/portal/purchases/vendors/${id}`);
  const v = ctx.vendors.find((x) => x.id === id);
  if (!v) notFound();
  const sb = await createClient();
  const [rows, waiting, { data: itemRows }] = await Promise.all([
    loadRequests(sb, ctx.me, { vendor: id, limit: 200 }), waitingCounts(), sb.rpc("pur_vendor_items", { p_vendor: id }),
  ]);
  const items = (itemRows ?? []) as VendorItem[];
  const visible = rows.filter((r) => r.status !== "draft" || r.requested_by === ctx.me.id);
  const names = await peopleNames(sb, visible.map((r) => r.requested_by));
  const edit = ctx.can("manage_vendors");
  const certUrl = v.tax_cert_path && (ctx.can("order") || edit)
    ? (await appFileUrls(sb, "purchases", [v.tax_cert_path], 600))[v.tax_cert_path] ?? null : null;
  const spend = new Map<string, number>();
  for (const r of visible) if (["approved", "ordered", "received", "reimbursed"].includes(r.status) && r.season)
    spend.set(r.season, (spend.get(r.season) ?? 0) + Number(r.actual_total ?? r.approved_total ?? r.est_total));

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Vendor" title={v.name}>
        {v.website && <a href={vendorUrl(v.website)!} target="_blank" rel="noreferrer" className={linkCls}>{v.website}</a>}
        {spend.size > 0 && <span className="ml-3">{Array.from(spend.entries()).sort().reverse().map(([s, n]) => `${seasonLabel(s)}: ${money(n)}`).join(" · ")}</span>}
      </PageHead>
      <PurNav active="vendors" can={ctx.can} waiting={waiting} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section>
          <h2 className={sectionTitle}>Purchases</h2>
          {visible.length ? (
            <ul className="mt-3 grid gap-1.5 text-sm">
              {visible.map((r) => (
                <li key={r.id} className={`flex flex-wrap items-baseline gap-x-3 ${(OPEN_STATUSES as string[]).includes(r.status) ? "" : "opacity-80"}`}>
                  <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>
                  <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link>
                  <StatusChip r={r} />
                  <span className="font-mono tabular-nums">{money(r.actual_total ?? r.approved_total ?? r.est_total)}</span>
                  <span className={muted}>{names[r.requested_by ?? ""]} · {shortDate(r.created_at.slice(0, 10))}</span>
                </li>
              ))}
            </ul>
          ) : <p className={`mt-3 text-sm ${muted}`}>No purchases yet.</p>}

          <h2 className={`${sectionTitle} mt-8`}>Items bought here</h2>
          {items.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                    <th className="py-1.5 pr-2">Item</th><th className="py-1.5 pr-2 text-right">Last price</th><th className="py-1.5 pr-2 text-right">Range</th>
                    <th className="py-1.5 pr-2 text-right">Times</th><th className="py-1.5">Last bought</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={`${it.part_no ?? ""}|${it.item}`} className="border-b border-[color:var(--p-border)]">
                      <td className="py-1.5 pr-2">
                        <Link href={`/portal/purchases/prices?q=${encodeURIComponent(it.part_no || it.item)}`} className={linkCls}>{it.item}</Link>
                        {it.part_no && <span className={`ml-2 font-mono text-xs ${faint}`}>{it.part_no}</span>}
                      </td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{money(Number(it.last_price))}</td>
                      <td className={`py-1.5 pr-2 text-right font-mono text-xs tabular-nums ${muted}`}>
                        {Number(it.low_price) === Number(it.high_price) ? "–" : `${money(Number(it.low_price))}–${money(Number(it.high_price))}`}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{it.times}</td>
                      <td className={`py-1.5 ${muted}`}><Link href={`/portal/purchases/${it.last_request}`} className="underline">{shortDate(it.last_on, true)}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className={`mt-3 text-sm ${muted}`}>Prices show up here once something from this vendor is ordered.</p>}
        </section>

        <aside className="grid content-start gap-4">
          <div className={`${panel} text-sm`}>
            <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Tax exemption</h2>
            <p className="mt-1">
              {v.tax_exempt ? "Exempt" : "Not exempt"}
              {v.tax_cert_expires ? ` · certificate good until ${shortDate(v.tax_cert_expires, true)}` : ""}
            </p>
            {certUrl && <a href={certUrl} target="_blank" rel="noreferrer" className={linkCls}>Open certificate</a>}
            {edit && <div className="mt-2"><CertUpload vendorId={v.id} hasCert={!!v.tax_cert_path} onSaved={setVendorCert.bind(null, v.id)} /></div>}
          </div>

          {edit ? (
            <div className={panel}>
              <h2 className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Details</h2>
              <ActionForm action={saveVendor.bind(null, v.id)} className="mt-3 grid gap-3">
                <Field label="Name"><input name="name" required maxLength={120} defaultValue={v.name} className={inputCls} /></Field>
                <Field label="Website"><input name="website" maxLength={200} defaultValue={v.website ?? ""} className={inputCls} /></Field>
                <Field label="Usual category">
                  <select name="default_category_id" defaultValue={v.default_category_id ?? ""} className={inputCls}>
                    <option value="">—</option>
                    {ctx.tree.options("out").map((o) => <option key={o.id} value={o.id}>{indentLabel(o)}</option>)}
                  </select>
                </Field>
                <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]"><input type="checkbox" name="tax_exempt" defaultChecked={v.tax_exempt} /> Tax exempt on file</label>
                <Field label="Certificate expires"><input type="date" name="tax_cert_expires" defaultValue={v.tax_cert_expires ?? ""} className={inputCls} /></Field>
                <Field label="Account login held by"><input name="account_owner" maxLength={120} defaultValue={v.account_owner ?? ""} className={inputCls} placeholder="e.g. team account, Finance Lead" /></Field>
                <Field label="Usually paid with">
                  <select name="preferred_method_id" defaultValue={v.preferred_method_id ?? ""} className={inputCls}>
                    <option value="">—</option>
                    {ctx.methods.filter((m) => !m.archived_at).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </Field>
                <Field label="Ships in (days)"><input name="ship_days" type="number" min={0} max={365} defaultValue={v.ship_days ?? ""} className={inputCls} /></Field>
                <Field label="Notes" hint="FRC discounts, sponsor ties, who to call"><textarea name="notes" rows={3} defaultValue={v.notes ?? ""} className={inputCls} /></Field>
                <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)]"><input type="checkbox" name="archived" defaultChecked={!!v.archived_at} /> Archived (hidden from pickers)</label>
              </ActionForm>
            </div>
          ) : (
            <div className={`${panel} grid gap-1 text-sm`}>
              {v.default_category_id && <p>Usual category: {ctx.tree.label(v.default_category_id, true)}</p>}
              {v.ship_days != null && <p>Usually ships in {v.ship_days} days</p>}
              {v.notes && <p className={muted}>{v.notes}</p>}
            </div>
          )}

          {edit && (
            <details className={panel}>
              <summary className={`cursor-pointer text-sm ${linkCls}`}>Merge into another vendor</summary>
              <p className={`mt-2 text-xs ${muted}`}>For duplicates. Every purchase and order moves to the vendor you pick, then this one is deleted.</p>
              <ActionForm action={mergeVendor.bind(null, v.id)} submitLabel="Merge" className="mt-2 grid gap-2">
                <select name="into" required className={inputCls} defaultValue="">
                  <option value="" disabled>Keep which vendor?</option>
                  {ctx.vendors.filter((x) => x.id !== v.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </ActionForm>
            </details>
          )}
        </aside>
      </div>
    </main>
  );
}
