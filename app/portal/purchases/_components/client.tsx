"use client";
import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { indentLabel } from "@/lib/finance";
import { CYCLES, REMIND_OPTIONS, addMonths, cycleLabel, remindLabel, type SubPick } from "@/lib/subscriptions";
import { CONDITIONS, FILE_KINDS, lineTotal, money, priceChange, priceSummary, ref, shortDate, type Line, type PricePoint, type PurRequest, type Vendor } from "@/lib/purchases";
import {
  addFile, cancelRequest, decide, deleteDraft, lookupPrices, receiveLine, removeFile, saveRequest, submitDraft, type ActionState,
} from "../actions";
import { Field, btnCta, btnGhost, btnSmall, errorBox, inputBase, inputCls, muted, faint } from "@/app/portal/sponsors/_components/ui";

export type Opt = { id: string; label: string; depth?: number };
const errText = "text-xs text-[color:var(--p-error-text)]";

/** A one-click button for a bound server action, with an optional "are you sure" step. */
export function ActButton({ action, label, confirm, className, after }: {
  action: () => Promise<ActionState>; label: string; confirm?: string; className?: string; after?: string;
}) {
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = () => start(async () => {
    const r = await action();
    if (r.error) setMsg(r.error);
    else { setMsg(null); setSure(false); if (after) router.push(after); else router.refresh(); }
  });
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {confirm && !sure ? (
        <button type="button" className={className ?? btnSmall} onClick={() => setSure(true)}>{label}</button>
      ) : (
        <>
          <button type="button" className={className ?? btnSmall} onClick={run} disabled={pending}>{pending ? "…" : confirm ? confirm : label}</button>
          {confirm && <button type="button" className={btnSmall} onClick={() => setSure(false)}>Keep</button>}
        </>
      )}
      {msg && <span className={errText} role="alert">{msg}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- price hints

/** Under a request line: what this part (or a similar item) cost before. Looks up after typing pauses. */
export function PriceHint({ part, name, exclude, price, vendorId, onPick }: {
  part: string; name: string; exclude: string | null; price: number; vendorId: string; onPick: (price: number) => void;
}) {
  const key = `${part.trim().toUpperCase()}|${name.trim().toLowerCase()}`;
  const usable = part.trim().length >= 2 || name.trim().length >= 3;
  const [found, setFound] = useState<{ key: string; points: PricePoint[] } | null>(null);
  useEffect(() => {
    if (!usable) return;
    let live = true;
    const t = setTimeout(() => {
      lookupPrices(part, name, exclude).then((points) => { if (live) setFound({ key, points }); }).catch(() => {});
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [key, usable, part, name, exclude]);
  if (!usable || !found || found.key !== key || !found.points.length) return null;

  const s = priceSummary(found.points);
  const q = part.trim() || name.trim();
  const all = <a href={`/portal/purchases/prices?q=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer" className="underline">all prices</a>;
  const pick = (p: PricePoint) => (
    <button type="button" onClick={() => onPick(p.unit_price)} className="font-mono font-semibold text-[color:var(--p-accent)] underline decoration-dotted"
      title="Use this price">{money(p.unit_price)}</button>
  );
  if (!s.last) {
    return s.quote ? (
      <p className={`text-xs ${faint}`}>Quoted {pick(s.quote)} at {s.quote.vendor_name ?? "a vendor"} on {ref(s.quote.num)}, not bought yet · {all}</p>
    ) : null;
  }
  const change = priceChange(price, s.last.unit_price);
  const cheaperElsewhere = s.low && s.low.vendor_id && s.low.vendor_id !== vendorId && s.low.unit_price < (price || s.last.unit_price) - 0.005;
  return (
    <p className={`text-xs ${muted}`}>
      {s.similar ? <>Similar item &ldquo;{s.last.item}&rdquo;: </> : null}
      Last bought {pick(s.last)} at {s.last.vendor_name ?? "an unknown vendor"} on {shortDate(s.last.bought_on, true)} ({ref(s.last.num)})
      {s.low && s.low.line_id !== s.last.line_id && <> · lowest {pick(s.low)} at {s.low.vendor_name ?? "an unknown vendor"}</>}
      {s.n > 1 && <> · bought {s.n} times</>}
      {change && change.pct !== 0 && price > 0 && (
        <span className={change.pct > 15 ? "font-semibold text-[color:var(--p-error-text)]" : ""}> · {change.label}</span>
      )}
      {cheaperElsewhere && <span className="font-semibold"> · cheaper at {s.low!.vendor_name}</span>}
      {" · "}{all}
    </p>
  );
}

// ---------------------------------------------------------------- request form

interface LineDraft { key: string; id?: string; name: string; part_no: string; url: string; qty: string; unit_price: string }
const blank = (): LineDraft => ({ key: crypto.randomUUID(), name: "", part_no: "", url: "", qty: "1", unit_price: "" });
const n = (v: string) => { const x = parseFloat(v.replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : 0; };

export interface FormProps {
  request?: PurRequest;
  lines?: Line[];
  vendors: Vendor[];
  categories: Opt[];
  funds: (Opt & { allowed: string[] })[];
  subteams: string[];
  emergencyLimit: number;
  smallMax: number;
  budgets: Record<string, { budget: number; used: number }>;
  fundLeft: Record<string, { used: number; size: number | null }>;
  categoryAncestors: Record<string, string[]>;
  canSubmit: boolean;
  /** Subscriptions & Renewals: active ones (for "renews an existing one"), people for the owner, me. */
  subs: SubPick[];
  members: { id: string; label: string }[];
  meId: string;
  /** New request started from a subscription's "Request the renewal in Purchases". */
  prefill?: Partial<PurRequest>;
  prefillLines?: { name: string; unit_price: number }[];
}

export function RequestForm(p: FormProps) {
  const r = p.request;
  const init: Partial<PurRequest> | undefined = r ?? p.prefill;
  const router = useRouter();
  const [state, submit, pending] = useKeptActionState<ActionState, FormData>(saveRequest.bind(null, r?.id ?? null), {});
  const [lines, setLines] = useState<LineDraft[]>(() =>
    p.lines?.length
      ? p.lines.map((l) => ({ key: l.id, id: l.id, name: l.name, part_no: l.part_no ?? "", url: l.url ?? "", qty: String(l.qty), unit_price: String(l.unit_price) }))
      : p.prefillLines?.length
        ? p.prefillLines.map((l) => ({ ...blank(), name: l.name, unit_price: String(l.unit_price) }))
        : [blank()]);
  const [vendorId, setVendorId] = useState(init?.vendor_id ?? "");
  const [category, setCategory] = useState(init?.category_id ?? "");
  const [fund, setFund] = useState(init?.fund_id ?? "");
  const [recurring, setRecurring] = useState<"none" | "subscription" | "renewal">(init?.recurring ?? "none");
  const [pays, setPays] = useState<"team" | "person">(r?.pays ?? "team");
  const [ship, setShip] = useState(r ? String(r.est_shipping || "") : "");
  const [tax, setTax] = useState(r ? String(r.est_tax || "") : "");
  const [emergency, setEmergency] = useState(r?.emergency ?? false);
  const vendor = p.vendors.find((v) => v.id === vendorId);

  const subtotal = lines.reduce((s, l) => s + lineTotal({ qty: n(l.qty), unit_price: n(l.unit_price) }), 0);
  const total = Math.round((subtotal + n(ship) + n(tax)) * 100) / 100;

  // Budget for the chosen category: the nearest budget line at or above it.
  const budget = useMemo(() => {
    for (const id of p.categoryAncestors[category] ?? []) if (p.budgets[id]) return p.budgets[id];
    return null;
  }, [category, p.budgets, p.categoryAncestors]);
  const fundsForCat = p.funds.filter((f) => !f.allowed.length || (p.categoryAncestors[category] ?? []).some((a) => f.allowed.includes(a)));
  const fl = fund ? p.fundLeft[fund] : null;

  // Saved: go to the purchase page.
  useEffect(() => {
    if (state.ok && state.id) router.push(`/portal/purchases/${state.id}`);
  }, [state.ok, state.id, state.savedAt, router]);

  const set = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <form onSubmit={submit} className="grid gap-6">
      <input type="hidden" name="lines" value={JSON.stringify(lines.map(({ id, name, part_no, url, qty, unit_price }) => ({ id, name, part_no, url, qty, unit_price })))} />

      <section className="portal-surface grid gap-4 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 sm:grid-cols-2">
        <Field label="What is it?" wide>
          <input name="title" required maxLength={160} defaultValue={init?.title} placeholder={recurring === "none" ? "e.g. Swerve module spares" : recurring === "renewal" ? "e.g. team9181.org domain renewal" : "e.g. Claude Team plan"} className={inputCls} />
        </Field>
        <Field label="Vendor" hint={vendor?.tax_exempt ? "Tax exempt on file: leave tax at $0." : vendor?.ship_days != null ? `Usually ships in ${vendor.ship_days} days.` : undefined}>
          <select name="vendor_id" value={vendorId} onChange={(e) => {
            setVendorId(e.target.value);
            const v = p.vendors.find((x) => x.id === e.target.value);
            if (v?.default_category_id && !category) setCategory(v.default_category_id);
            if (v?.tax_exempt) setTax("");
          }} className={inputCls}>
            <option value="">Pick a vendor…</option>
            {p.vendors.filter((v) => !v.archived_at || v.id === vendorId).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            <option value="">— Not listed: add it below —</option>
          </select>
        </Field>
        {!vendorId ? (
          <Field label="New vendor" hint="Only if it isn't in the list.">
            <span className="flex gap-2">
              <input name="vendor_name" maxLength={120} placeholder="Name" className={inputCls} />
              <input name="vendor_site" maxLength={200} placeholder="website.com" className={inputCls} />
            </span>
          </Field>
        ) : <span />}

        <Field label="Category" hint={budget ? `${money(Math.max(0, budget.budget - budget.used))} left of ${money(budget.budget)} this season` : "No budget set for this category"}>
          <select name="category_id" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            <option value="">Pick a category…</option>
            {p.categories.map((o) => <option key={o.id} value={o.id}>{indentLabel({ label: o.label, depth: o.depth ?? 0 })}</option>)}
          </select>
        </Field>
        <Field label="Paid from" hint={fl ? (fl.size != null ? `${money(Math.max(0, fl.size - fl.used))} left in this grant` : `${money(fl.used)} spent from it so far`) : "General team money"}>
          <select name="fund_id" value={fund} onChange={(e) => setFund(e.target.value)} className={inputCls}>
            <option value="">General (unrestricted)</option>
            {fundsForCat.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
        {budget && total > 0 && budget.used + total > budget.budget && (
          <p className={`${errorBox} sm:col-span-2`}>This goes over the {money(budget.budget)} budget for that category. You can still ask: it needs a Finance sign-off.</p>
        )}

        <Field label="Priority" hint="Set a priority, a needed-by date, or both.">
          <select name="priority" defaultValue={r?.priority ?? "normal"} className={inputCls}>
            <option value="">No priority</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>
        </Field>
        <Field label="Needed by">
          <input type="date" name="needed_by" defaultValue={r?.needed_by ?? ""} className={inputCls} />
        </Field>
        <Field label="Sub-team">
          <select name="subteam" defaultValue={r?.subteam ?? ""} className={inputCls}>
            <option value="">—</option>
            {p.subteams.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <span />
        <Field label="Why do we need it?" wide>
          <textarea name="reason" rows={2} maxLength={2000} defaultValue={init?.reason ?? ""} className={inputCls} placeholder="One or two lines for the approver" />
        </Field>
      </section>

      <RecurringSection kind={recurring} setKind={setRecurring} r={init} subs={p.subs} members={p.members} meId={p.meId}
        onRenewPick={(s) => {
          if (s.vendor_id && !vendorId) setVendorId(s.vendor_id);
          if (s.category_id && !category) setCategory(s.category_id);
        }} />

      <section className="portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5">
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Items</h2>
        {recurring !== "none" && <p className={`mt-1 text-xs ${muted}`}>Enter the price for one billing cycle (for example one month, or one year of the domain).</p>}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">
                <th className="py-1 pr-2">Item</th><th className="py-1 pr-2">Part #</th><th className="py-1 pr-2">Link</th>
                <th className="w-20 py-1 pr-2">Qty</th><th className="w-28 py-1 pr-2">Each</th><th className="w-24 py-1 text-right">Total</th><th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <Fragment key={l.key}>
                <tr>
                  <td className="py-1 pr-2"><input value={l.name} onChange={(e) => set(l.key, { name: e.target.value })} maxLength={200} className={inputCls} aria-label="Item" placeholder="What" /></td>
                  <td className="py-1 pr-2"><input value={l.part_no} onChange={(e) => set(l.key, { part_no: e.target.value })} maxLength={80} className={inputCls} aria-label="Part number" /></td>
                  <td className="py-1 pr-2"><input value={l.url} onChange={(e) => set(l.key, { url: e.target.value })} maxLength={1000} className={inputCls} aria-label="Link" placeholder="https://" /></td>
                  <td className="py-1 pr-2"><input value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} inputMode="decimal" className={inputCls} aria-label="Quantity" /></td>
                  <td className="py-1 pr-2"><input value={l.unit_price} onChange={(e) => set(l.key, { unit_price: e.target.value })} inputMode="decimal" className={inputCls} aria-label="Price each" placeholder="0.00" /></td>
                  <td className="py-1 text-right font-mono tabular-nums">{money(lineTotal({ qty: n(l.qty), unit_price: n(l.unit_price) }))}</td>
                  <td className="py-1 pl-2 text-right">
                    {lines.length > 1 && <button type="button" className={btnSmall} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove item">×</button>}
                  </td>
                </tr>
                <tr><td colSpan={7} className="pb-1.5">
                  <PriceHint part={l.part_no} name={l.name} exclude={r?.id ?? null} price={n(l.unit_price)} vendorId={vendorId}
                    onPick={(price) => set(l.key, { unit_price: price.toFixed(2) })} />
                </td></tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className={`${btnSmall} mt-2`} onClick={() => setLines((ls) => [...ls, blank()])}>+ Add item</button>
        <div className="mt-4 grid max-w-sm gap-2 justify-self-end text-sm sm:ml-auto">
          <div className="flex justify-between"><span className={muted}>Items</span><span className="font-mono tabular-nums">{money(subtotal)}</span></div>
          <label className="flex items-center justify-between gap-2"><span className={muted}>Shipping (est.)</span>
            <input name="est_shipping" value={ship} onChange={(e) => setShip(e.target.value)} inputMode="decimal" className={`${inputBase} w-28 text-right`} placeholder="0.00" /></label>
          <label className="flex items-center justify-between gap-2"><span className={muted}>Tax (est.)</span>
            <input name="est_tax" value={tax} onChange={(e) => setTax(e.target.value)} inputMode="decimal" className={`${inputBase} w-28 text-right`} placeholder="0.00" /></label>
          <div className="flex justify-between border-t border-[color:var(--p-border)] pt-2 font-semibold"><span>Total</span><span className="font-mono tabular-nums">{money(total)}</span></div>
          <p className={`text-xs ${faint}`}>{total <= p.smallMax ? `Up to ${money(p.smallMax)}: one approver.` : "Bigger requests need a Lead (and over the large limit, two approvers)."}</p>
        </div>
      </section>

      <section className="portal-surface grid gap-4 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 sm:grid-cols-2">
        <fieldset className="sm:col-span-2">
          <legend className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Who pays?</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm text-[color:var(--p-text)]">
            <label className="flex items-center gap-2"><input type="radio" name="pays" value="team" checked={pays === "team"} onChange={() => setPays("team")} /> The team buys it</label>
            <label className="flex items-center gap-2"><input type="radio" name="pays" value="person" checked={pays === "person"} onChange={() => setPays("person")} /> I paid (or will pay) and want to be paid back</label>
          </div>
        </fieldset>
        {pays === "person" && (
          <>
            <Field label="Receipt total" hint="If you've already bought it. Upload the receipt on the next page.">
              <input name="actual_total" defaultValue={r?.actual_total ?? ""} inputMode="decimal" className={inputCls} placeholder="0.00" />
            </Field>
            <Field label="Bought on"><input type="date" name="purchased_on" defaultValue={r?.purchased_on ?? ""} className={inputCls} /></Field>
          </>
        )}
        <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
          <input type="checkbox" name="emergency" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} className="mt-1" />
          <span>
            <b>Emergency buy</b> (already bought at an event or in a pinch). Up to {money(p.emergencyLimit)} it&apos;s approved right away and reviewed afterwards.
            {emergency && total > p.emergencyLimit && <span className="block text-[color:var(--p-error-text)]">This is over the {money(p.emergencyLimit)} emergency limit, so it will need a normal approval.</span>}
          </span>
        </label>
      </section>

      {state.error && <p className={errorBox} role="alert">{state.error}{state.message ? ` ${state.message}` : ""}</p>}
      {!p.canSubmit && <p className={errorBox}>Submitting is limited to selected students right now. You can save a draft and ask a Lead.</p>}
      <div className="flex flex-wrap gap-3">
        {p.canSubmit && <button type="submit" name="intent" value="submit" className={btnCta} disabled={pending}>{pending ? "Saving…" : r?.status === "submitted" ? "Save changes" : "Submit for approval"}</button>}
        {(!r || r.status === "draft") && <button type="submit" name="intent" value="save" className={btnGhost} disabled={pending}>Save draft</button>}
        <button type="button" className={btnGhost} disabled={pending}
          onClick={() => (window.history.length > 1 ? router.back() : router.push(r ? `/portal/purchases/${r.id}` : "/portal/purchases"))}>Cancel</button>
      </div>
      {r?.status === "submitted" && <p className={`text-xs ${faint}`}>Changing a waiting request clears any approvals it already has.</p>}
    </form>
  );
}

// ---------------------------------------------------------------- subscriptions & renewals

const RECURRING = [
  { key: "none", label: "One-time purchase", hint: "Parts, tools, registration…" },
  { key: "subscription", label: "Subscription", hint: "Charged again every month or year (software, services)" },
  { key: "renewal", label: "Needs renewing", hint: "Expires and must be renewed (domain, license, membership)" },
] as const;

/** "What kind of purchase?" — picking Subscription or Renewal opens the extra details. */
function RecurringSection({ kind, setKind, r, subs, members, meId, onRenewPick }: {
  kind: "none" | "subscription" | "renewal"; setKind: (k: "none" | "subscription" | "renewal") => void;
  r?: Partial<PurRequest>; subs: SubPick[]; members: { id: string; label: string }[]; meId: string;
  onRenewPick: (s: SubPick) => void;
}) {
  const [renews, setRenews] = useState(r?.sub_renews ?? "");
  const picked = subs.find((s) => s.id === renews);
  const initialCycle = r?.sub_cycle_months ?? picked?.cycle_months ?? (kind === "renewal" ? 12 : 1);
  const [cycle, setCycle] = useState(CYCLES.some((c) => c.months === initialCycle) ? String(initialCycle) : "custom");
  const [custom, setCustom] = useState(CYCLES.some((c) => c.months === initialCycle) ? "" : String(initialCycle));
  const [auto, setAuto] = useState(r?.sub_auto_renew ?? (kind !== "renewal"));
  const [remind, setRemind] = useState(String(r?.sub_remind_days ?? (kind === "renewal" ? 30 : 7)));
  const [owner, setOwner] = useState(r?.sub_owner ?? meId);
  const [account, setAccount] = useState(r?.sub_account ?? "");
  const [manage, setManage] = useState(r?.sub_manage_url ?? "");
  const [nextDue, setNextDue] = useState(r?.sub_next_due ?? "");
  const months = cycle === "custom" ? Number(custom) || 0 : Number(cycle);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const autoNext = months > 0 ? addMonths(picked?.next_due && picked.next_due > today ? picked.next_due : today, months) : "";

  const choose = (k: typeof kind) => {
    setKind(k);
    if (r?.recurring && r.recurring !== "none") return; // editing: keep what they had
    if (k === "renewal") { setCycle("12"); setAuto(false); setRemind("30"); }
    if (k === "subscription") { setCycle("1"); setAuto(true); setRemind("7"); }
  };
  const pickRenews = (id: string) => {
    setRenews(id);
    const s = subs.find((x) => x.id === id);
    if (!s) return;
    if (CYCLES.some((c) => c.months === s.cycle_months)) { setCycle(String(s.cycle_months)); setCustom(""); } else { setCycle("custom"); setCustom(String(s.cycle_months)); }
    setAuto(s.auto_renew); setRemind(String(s.remind_days));
    if (s.owner_id) setOwner(s.owner_id);
    setAccount(s.account_login ?? ""); setManage(s.manage_url ?? "");
    onRenewPick(s);
  };

  return (
    <section className="portal-surface grid gap-4 rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)] p-5 sm:grid-cols-2">
      <fieldset className="sm:col-span-2">
        <legend className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">What kind of purchase?</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {RECURRING.map((k) => (
            <label key={k.key} className={`flex items-start gap-2 rounded-lg border p-2.5 text-sm text-[color:var(--p-text)] ${kind === k.key ? "border-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border)]"}`}>
              <input type="radio" name="recurring" value={k.key} checked={kind === k.key} onChange={() => choose(k.key)} className="mt-1" />
              <span><b>{k.label}</b><span className={`block text-xs ${muted}`}>{k.hint}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      {kind !== "none" && (
        <>
          <p className={`text-sm sm:col-span-2 ${muted}`}>
            Once approved, this shows up in Finances under Subscriptions &amp; Renewals, and the owner gets a reminder before it {kind === "renewal" ? "expires" : "renews"}.
          </p>
          {subs.length > 0 && (
            <Field label="Is this renewing one we already have?" wide hint={picked ? `Currently ${money(picked.amount)} ${cycleLabel(picked.cycle_months).toLowerCase()}${picked.next_due ? `, next date ${shortDate(picked.next_due, true)}` : ""}. Approval updates it instead of adding a new one.` : "Leave on “No” for something new."}>
              <select name="sub_renews" value={renews} onChange={(e) => pickRenews(e.target.value)} className={inputCls}>
                <option value="">No, it&apos;s new</option>
                {subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <Field label={kind === "renewal" ? "Renews every" : "Billed"} hint={cycle === "custom" ? "Months between charges or renewals." : undefined}>
            <span className="flex gap-2">
              <select name="sub_cycle_months" value={cycle} onChange={(e) => setCycle(e.target.value)} className={inputCls}>
                {CYCLES.map((c) => <option key={c.months} value={c.months}>{c.label}</option>)}
                <option value="custom">Custom…</option>
              </select>
              {cycle === "custom" && (
                <input name="sub_cycle_custom" type="number" min={1} max={120} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Months" aria-label="Months between renewals" className={`${inputCls} max-w-28`} />
              )}
            </span>
          </Field>
          <Field label={kind === "renewal" ? "Next expiry / renewal date" : "Next charge after this one"}
            hint={autoNext ? `Leave blank to use ${shortDate(autoNext, true)} (one cycle after approval).` : undefined}>
            <input type="date" name="sub_next_due" value={nextDue} onChange={(e) => setNextDue(e.target.value)} className={inputCls} />
          </Field>
          <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
            <input type="checkbox" name="sub_auto_renew" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="mt-1" />
            <span><b>Renews automatically</b><span className={`block text-xs ${muted}`}>
              Tick if the card is charged by itself each time. Untick if someone has to renew it by hand.</span></span>
          </label>
          <Field label="Owner" hint="Who looks after it and gets the reminders.">
            <select name="sub_owner" value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls}>
              {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Remind">
            <select name="sub_remind_days" value={remind} onChange={(e) => setRemind(e.target.value)} className={inputCls}>
              {REMIND_OPTIONS.map((d) => <option key={d} value={d}>{remindLabel(d)}</option>)}
            </select>
          </Field>
          <Field label="Account / login" hint="Which account it's under, e.g. team@platypirates.org. Never a password.">
            <input name="sub_account" value={account} onChange={(e) => setAccount(e.target.value)} maxLength={200} autoComplete="off" className={inputCls} />
          </Field>
          <Field label="Manage / cancel link">
            <input name="sub_manage_url" value={manage} onChange={(e) => setManage(e.target.value)} maxLength={500} placeholder="https://" className={inputCls} />
          </Field>
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- decisions

export function DecidePanel({ id, mode, categories, funds, categoryId, fundId }: {
  id: string; mode: "approve" | "overrun" | "review"; categories: Opt[]; funds: Opt[]; categoryId: string | null; fundId: string | null;
}) {
  const [note, setNote] = useState("");
  const [cat, setCat] = useState(categoryId ?? "");
  const [fund, setFund] = useState(fundId ?? "general");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const go = (d: "approve" | "decline" | "send_back" | "overrun_ok" | "reviewed") => start(async () => {
    const changed = mode === "approve" && (cat !== (categoryId ?? "") || fund !== (fundId ?? "general"));
    const r = await decide(id, d, note, changed ? cat || null : null, changed ? fund : null);
    if (r.error) setMsg(r.error); else { setMsg(null); router.refresh(); }
  });
  return (
    <div className="grid gap-3">
      {mode === "approve" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <select value={cat} onChange={(e) => setCat(e.target.value)} className={inputCls}>
              {categories.map((o) => <option key={o.id} value={o.id}>{indentLabel({ label: o.label, depth: o.depth ?? 0 })}</option>)}
            </select>
          </Field>
          <Field label="Paid from">
            <select value={fund} onChange={(e) => setFund(e.target.value)} className={inputCls}>
              <option value="general">General (unrestricted)</option>
              {funds.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>
        </div>
      )}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={inputCls}
        placeholder={mode === "approve" ? "Note (needed to decline or send back)" : "Note (optional)"} aria-label="Note" />
      <div className="flex flex-wrap gap-2">
        {mode === "approve" && <>
          <button type="button" className={btnCta} disabled={pending} onClick={() => go("approve")}>Approve</button>
          <button type="button" className={btnGhost} disabled={pending} onClick={() => go("send_back")}>Send back for changes</button>
          <button type="button" className={btnGhost} disabled={pending} onClick={() => go("decline")}>Decline</button>
        </>}
        {mode === "overrun" && <button type="button" className={btnCta} disabled={pending} onClick={() => go("overrun_ok")}>Approve the new total</button>}
        {mode === "review" && <>
          <button type="button" className={btnCta} disabled={pending} onClick={() => go("reviewed")}>Looks fine</button>
          <button type="button" className={btnGhost} disabled={pending} onClick={() => go("decline")}>Don&apos;t pay this back</button>
        </>}
      </div>
      {msg && <p className={errText} role="alert">{msg}</p>}
    </div>
  );
}

export function OwnerActions({ id, status, neverSubmitted }: { id: string; status: string; neverSubmitted: boolean }) {
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" && <ActButton action={submitDraft.bind(null, id)} label="Submit for approval" className={btnCta} />}
      {status === "draft" && neverSubmitted && <ActButton action={deleteDraft.bind(null, id)} label="Delete draft" confirm="Yes, delete it" after="/portal/purchases" />}
      {(status === "draft" && !neverSubmitted || status === "submitted" || status === "approved") && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (optional)" className={`${inputBase} w-44`} aria-label="Why cancel" />
          <ActButton action={() => cancelRequest(id, note)} label="Cancel request" confirm="Yes, cancel it" />
        </span>
      )}
    </div>
  );
}

export function CancelButton({ id }: { id: string }) {
  const [note, setNote] = useState("");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why" className={`${inputBase} w-44`} aria-label="Why cancel" />
      <ActButton action={() => cancelRequest(id, note)} label="Cancel purchase" confirm="Yes, cancel it" />
    </span>
  );
}

// ---------------------------------------------------------------- receiving

export function ReceiveRow({ line, canReceive }: { line: Line; canReceive: boolean }) {
  const [qty, setQty] = useState(String(line.qty_received || line.qty));
  const [cond, setCond] = useState<string>(line.condition ?? "good");
  const [note, setNote] = useState(line.receive_note ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const done = line.qty_received >= line.qty;
  if (!canReceive) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" className={`${inputBase} w-16 py-0.5 text-xs`} aria-label="How many arrived" />
      <select value={cond} onChange={(e) => setCond(e.target.value)} className={`${inputBase} py-0.5 text-xs`} aria-label="Condition">
        {CONDITIONS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
      </select>
      {cond !== "good" && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's wrong" className={`${inputBase} w-36 py-0.5 text-xs`} aria-label="Note" />}
      <button type="button" className={btnSmall} disabled={pending} onClick={() => start(async () => {
        const r = await receiveLine(line.id, n(qty), cond, note);
        if (r.error) setMsg(r.error); else { setMsg(null); router.refresh(); }
      })}>{pending ? "…" : done ? "Update" : "Received"}</button>
      {msg && <span className={errText} role="alert">{msg}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- files

export function FileBox({ target, canAdd, files, defaultKind = "receipt" }: {
  target: { requestId?: string; orderId?: string };
  canAdd: boolean;
  files: { id: string; name: string; kind: string; url?: string; canRemove: boolean }[];
  defaultKind?: string;
}) {
  const [kind, setKind] = useState(defaultKind);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const label = (k: string) => FILE_KINDS.find((x) => x.key === k)?.label ?? k;
  return (
    <div className="grid gap-2 text-sm">
      {files.length ? (
        <ul className="grid gap-1">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2">
              <span className={`font-mono text-[0.6rem] uppercase ${faint}`}>{label(f.kind)}</span>
              {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="text-[color:var(--p-accent)] underline">{f.name}</a> : <span>{f.name}</span>}
              {f.canRemove && <ActButton action={removeFile.bind(null, f.id)} label="Remove" confirm="Yes, remove" />}
            </li>
          ))}
        </ul>
      ) : <p className={muted}>No files yet.</p>}
      {canAdd && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${inputBase} py-1 text-xs`} aria-label="Kind of file">
            {FILE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <label className={`${btnSmall} cursor-pointer`}>
            {busy ? "Uploading…" : "Upload a file"}
            <input type="file" className="sr-only" accept="image/*,application/pdf" disabled={busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > 25 * 1024 * 1024) { setMsg("That file is over 25 MB."); return; }
                setBusy(true);
                const safe = f.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
                const folder = target.requestId ? `requests/${target.requestId}` : `orders/${target.orderId}`;
                const path = `${folder}/${crypto.randomUUID()}-${safe}`;
                const { error } = await createClient().storage.from("purchases").upload(path, f, { contentType: f.type || "application/octet-stream" });
                if (error) { setBusy(false); setMsg(error.message); return; }
                const r = await addFile(target, path, f.name, kind);
                setBusy(false);
                setMsg(r.error ?? null);
                if (!r.error) router.refresh();
              }} />
          </label>
          {msg && <span className={errText} role="alert">{msg}</span>}
        </div>
      )}
    </div>
  );
}

/** Upload a vendor's tax-exempt certificate. */
export function CertUpload({ vendorId, hasCert, onSaved }: { vendorId: string; hasCert: boolean; onSaved: (path: string | null) => Promise<ActionState> }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <label className={`${btnSmall} cursor-pointer`}>
        {busy ? "Uploading…" : hasCert ? "Replace certificate" : "Upload certificate"}
        <input type="file" className="sr-only" accept="image/*,application/pdf" disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            const safe = f.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "certificate";
            const path = `vendors/${vendorId}/${crypto.randomUUID()}-${safe}`;
            const { error } = await createClient().storage.from("purchases").upload(path, f, { contentType: f.type || "application/octet-stream" });
            if (error) { setBusy(false); setMsg(error.message); return; }
            const r = await onSaved(path);
            setBusy(false);
            setMsg(r.error ?? null);
            if (!r.error) router.refresh();
          }} />
      </label>
      {hasCert && <ActButton action={() => onSaved(null)} label="Remove" confirm="Yes, remove" />}
      {msg && <span className={errText} role="alert">{msg}</span>}
    </span>
  );
}

/** Tick-all helper for the To order page. */
export function OrderPicker({ requests }: { requests: { id: string; label: string; total: number }[] }) {
  const [on, setOn] = useState<Set<string>>(() => new Set(requests.map((r) => r.id)));
  const sum = requests.filter((r) => on.has(r.id)).reduce((s, r) => s + r.total, 0);
  return (
    <div className="grid gap-1 text-sm">
      {requests.map((r) => (
        <label key={r.id} className="flex items-center gap-2">
          <input type="checkbox" name="request_ids" value={r.id} checked={on.has(r.id)}
            onChange={(e) => setOn((s) => { const x = new Set(s); if (e.target.checked) x.add(r.id); else x.delete(r.id); return x; })} />
          <span className="flex-1">{r.label}</span>
          <span className="font-mono tabular-nums">{money(r.total)}</span>
        </label>
      ))}
      <p className={`text-xs ${faint}`}>Approved total of the ticked requests: {money(sum)}</p>
    </div>
  );
}
