import { createClient } from "@/utils/supabase/server";
import { activeMembers, type PurContext } from "@/lib/purchases-server";
import { METHOD_KINDS, type Method } from "@/lib/purchases";
import { AUTO_TRACKING, carriersOn } from "@/lib/tracking-carriers";
import { CARRIERS, LIVE_CARRIERS } from "@/lib/tracking";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { saveMethod, saveSettings } from "../actions";
import { Field, faint, inputCls, muted, panel, sectionTitle } from "../../_components/ui";

/** The settings themselves, shown on this app's Settings page and in the Settings app. The caller checks who may open it. */
export default async function PurchaseSettings({ ctx }: { ctx: PurContext }) {
  const sb = await createClient();
  const [members, { data: accounts }] = await Promise.all([
    activeMembers(sb),
    sb.from("fin_accounts").select("id, name").is("archived_at", null).order("sort"),
  ]);
  const s = ctx.settings;
  const check = "flex items-center gap-2 text-sm text-[color:var(--p-text)]";

  const methodForm = (m: Method | null) => (
    <ActionForm action={saveMethod.bind(null, m?.id ?? null)} resetOnSave={!m} submitLabel={m ? "Save" : "Add payment method"} className="grid gap-3 sm:grid-cols-4">
      <Field label="Name"><input name="name" required maxLength={80} defaultValue={m?.name} className={inputCls} placeholder="e.g. Team Visa ••1234" /></Field>
      <Field label="Kind">
        <select name="kind" defaultValue={m?.kind ?? "card"} className={inputCls}>
          {METHOD_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </Field>
      <Field label="Finances account" hint="Where the money comes out">
        <select name="account_id" defaultValue={m?.account_id ?? ""} className={inputCls}>
          <option value="">—</option>
          {((accounts ?? []) as { id: string; name: string }[]).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      <Field label="Order" hint="Smaller comes first"><input name="sort" type="number" defaultValue={m?.sort ?? 50} className={inputCls} /></Field>
      <Field label="Who holds it" hint="Only they can record orders with it. Leave empty for anyone with Place orders." wide>
        <select name="holder_ids" multiple defaultValue={m?.holder_ids ?? []} className={`${inputCls} h-28`}>
          {members.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </Field>
      {m && <label className={check}><input type="checkbox" name="archived" defaultChecked={!!m.archived_at} /> Archived</label>}
    </ActionForm>
  );

  const live = carriersOn();
  return (
    <>
      {AUTO_TRACKING && <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Package tracking</h2>
        <p className={`mt-1 text-sm ${muted}`}>These carriers can update a purchase&apos;s arrival date by themselves, once their keys are in Vercel (PURCHASES-SETUP.md has the steps). Every other carrier gets a tracking link.</p>
        <ul className="mt-2 grid gap-1 text-sm">
          {LIVE_CARRIERS.map((c) => <li key={c}><b>{CARRIERS[c]}</b>: {live[c] ? "on" : "off, no key yet"}</li>)}
        </ul>
      </section>}
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Approvals and requests</h2>
        <ActionForm action={saveSettings} className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Small purchases: one approver up to ($)" hint="Anyone with Approve small or Approve large">
            <input name="small_max" defaultValue={s.small_max} inputMode="decimal" className={inputCls} />
          </Field>
          <Field label="Two approvers over ($)" hint="One of them needs Finance sign-off">
            <input name="large_over" defaultValue={s.large_over} inputMode="decimal" className={inputCls} />
          </Field>
          <label className={check}><input type="checkbox" name="signoff_restricted" defaultChecked={s.signoff_restricted} /> Restricted grant funds need a Finance sign-off</label>
          <label className={check}><input type="checkbox" name="signoff_over_budget" defaultChecked={s.signoff_over_budget} /> Going over a category budget needs a Finance sign-off</label>
          <Field label="Ask again when the real cost is over by more than (%)">
            <input name="overrun_pct" defaultValue={s.overrun_pct} inputMode="decimal" className={inputCls} />
          </Field>
          <Field label="…and more than ($)" hint="Both have to be true, so small rounding doesn't bother anyone">
            <input name="overrun_abs" defaultValue={s.overrun_abs} inputMode="decimal" className={inputCls} />
          </Field>
          <Field label="Emergency buys approved right away up to ($)" hint="Reviewed by an approver afterwards. 0 turns emergency buys off.">
            <input name="emergency_limit" defaultValue={s.emergency_limit} inputMode="decimal" className={inputCls} />
          </Field>
          <Field label="Offer a sponsor listing once someone has given ($)" hint="Confirmed gifts from Purchases, all seasons together">
            <input name="gift_sponsor_at" defaultValue={s.gift_sponsor_at} inputMode="decimal" className={inputCls} />
          </Field>
          <Field label="Who can submit requests">
            <select name="submit_mode" defaultValue={s.submit_mode} className={inputCls}>
              <option value="everyone">Everyone with Submit (all students by default)</option>
              <option value="selected">Student leaders and selected students only</option>
            </select>
          </Field>
          <Field label="Sub-teams" hint="One per line, for the request form and filters" wide>
            <textarea name="subteams" rows={4} defaultValue={s.subteams.join("\n")} className={inputCls} />
          </Field>
        </ActionForm>
        <p className={`mt-3 text-xs ${faint}`}>With &ldquo;selected only&rdquo;, turn Submit on for individual students under Permissions → People.</p>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Payment methods</h2>
        <p className={`mt-1 text-sm ${muted}`}>How orders get paid. Each one points at a Finances account so the expense lands in the right place. Out-of-pocket purchases don&apos;t need one.</p>
        <div className="mt-4 grid gap-6">
          {ctx.methods.map((m) => (
            <div key={m.id} className={`border-t border-[color:var(--p-border)] pt-4 ${m.archived_at ? "opacity-60" : ""}`}>{methodForm(m)}</div>
          ))}
          <div className="border-t border-[color:var(--p-border)] pt-4">{methodForm(null)}</div>
        </div>
      </section>
    </>
  );
}
