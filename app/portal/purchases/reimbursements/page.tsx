import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { loadRequests, peopleNames, requirePur, waitingCounts, type SB } from "@/lib/purchases-server";
import { PAYOUT_METHODS, money, ref, shortDate, todayCT, type PurRequest } from "@/lib/purchases";
import { Empty, Flag, PageHead, PurNav, faint, linkCls, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Pay back · Purchases" };

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from.slice(0, 10))) / 864e5);

/** Purchases with a receipt of their own, or on the one they were split with (0115). */
async function receiptIds(sb: SB, list: PurRequest[]): Promise<Set<string>> {
  if (!list.length) return new Set();
  const root = (r: Pick<PurRequest, "id" | "split_from">) => r.split_from ?? r.id;
  const roots = Array.from(new Set(list.map(root))).join(",");
  const { data: family } = await sb.from("pur_requests").select("id, split_from").or(`id.in.(${roots}),split_from.in.(${roots})`).neq("status", "cancelled");
  const rows = (family ?? []) as Pick<PurRequest, "id" | "split_from">[];
  const { data: files } = await sb.from("pur_files").select("request_id").eq("kind", "receipt").in("request_id", rows.map((r) => r.id));
  const got = new Set((files ?? []).map((f) => f.request_id as string));
  const rootsIn = new Set(rows.filter((r) => got.has(r.id)).map(root));
  return new Set(list.filter((r) => rootsIn.has(root(r))).map((r) => r.id));
}

export default async function Reimbursements() {
  const ctx = await requirePur("/portal/purchases/reimbursements", "pay_out");
  const sb = await createClient();
  const [approved, waiting, { data: recent }] = await Promise.all([
    loadRequests(sb, ctx.me, { status: ["approved"] }).then((rs) => rs.filter((r) => r.pays === "person")),
    waitingCounts(),
    sb.from("pur_payouts").select("request_id, payee_id, amount, paid_on, method, reference").order("paid_on", { ascending: false }).limit(25),
  ]);
  const owed = approved.filter((r) => !r.gift);
  const gifts = approved.filter((r) => r.gift);
  const payeeIds = Array.from(new Set(owed.map((r) => r.requested_by).filter(Boolean) as string[]));
  const [names, { data: prefs }, hasReceipt, recentReqs] = await Promise.all([
    peopleNames(sb, [...payeeIds, ...gifts.map((r) => r.requested_by), ...(recent ?? []).map((p) => p.payee_id as string)]),
    payeeIds.length ? sb.from("pur_payout_prefs").select("user_id, method, handle").in("user_id", payeeIds) : Promise.resolve({ data: [] }),
    receiptIds(sb, approved),
    loadRequests(sb, ctx.me, { ids: (recent ?? []).map((p) => p.request_id as string) }),
  ]);
  const prefBy = new Map((prefs ?? []).map((p) => [p.user_id as string, p]));
  const today = todayCT();
  const byPerson = new Map<string, PurRequest[]>();
  for (const r of owed) byPerson.set(r.requested_by ?? "", [...(byPerson.get(r.requested_by ?? "") ?? []), r]);
  const people = Array.from(byPerson.entries()).sort(([, a], [, b]) =>
    (a.map((r) => r.approved_at ?? "").sort()[0] ?? "").localeCompare(b.map((r) => r.approved_at ?? "").sort()[0] ?? ""));
  const reqTitle = new Map(recentReqs.map((r) => [r.id, `${ref(r.num)} ${r.title}`]));

  return (
    <main className="mx-auto max-w-[1600px] px-6 py-10">
      <PageHead eyebrowText="BUY · Pay back" title="Owed to people">
        Approved out-of-pocket purchases, oldest first. Open one to record the payout once the receipt is in.
      </PageHead>
      <PurNav active="payback" can={ctx.can} waiting={waiting} />
      {people.length ? (
        <ul className="mt-6 grid gap-4">
          {people.map(([pid, list]) => {
            const pref = prefBy.get(pid);
            const sum = list.reduce((s, r) => s + Number(r.actual_total ?? r.approved_total ?? 0), 0);
            return (
              <li key={pid} className={panel}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={sectionTitle}>{names[pid] ?? "Someone"}</h2>
                  <span className="font-mono text-lg font-bold tabular-nums">{money(sum)}</span>
                </div>
                <p className={`text-sm ${muted}`}>
                  {pref ? <>Prefers {PAYOUT_METHODS.find((m) => m.key === pref.method)?.label}{pref.handle ? <>: <span className="font-mono">{pref.handle as string}</span></> : null}</> : "No payout preference saved yet."}
                </p>
                <ul className="mt-3 grid gap-1.5 text-sm">
                  {list.map((r) => {
                    const age = r.approved_at ? days(r.approved_at, today) : 0;
                    return (
                      <li key={r.id} className="flex flex-wrap items-baseline gap-x-3">
                        <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>
                        <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link>
                        <span className="font-mono tabular-nums">{money(r.actual_total ?? r.approved_total)}</span>
                        {!hasReceipt.has(r.id) && <Flag tone="warn">No receipt yet</Flag>}
                        {r.overrun_pending && <Flag tone="bad">Over approved</Flag>}
                        {pid === ctx.me.id && <span className={`text-xs ${muted}`}>Yours, so someone else has to pay it back</span>}
                        {age > 14 && <Flag tone="bad">{age} days waiting</Flag>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      ) : <div className="mt-6"><Empty>Nobody is waiting to be paid back.</Empty></div>}

      {gifts.length > 0 && (
        <section className="mt-10">
          <h2 className={sectionTitle}>Gifts to confirm</h2>
          <p className={`mt-1 text-sm ${muted}`}>Nothing to pay back. Open one, check the receipt, and record it so it counts toward their total.</p>
          <ul className="mt-3 grid gap-1.5 text-sm">
            {gifts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3">
                <span className={`font-mono text-xs ${faint}`}>{ref(r.num)}</span>
                <Link href={`/portal/purchases/${r.id}`} className={linkCls}>{r.title}</Link>
                <span className="font-mono tabular-nums">{money(r.actual_total ?? r.approved_total)}</span>
                <span className={muted}>{names[r.requested_by ?? ""] ?? "Someone"}</span>
                {r.requested_by === ctx.me.id && ctx.me.role !== "lead" && <span className={`text-xs ${muted}`}>Yours, so someone else has to confirm it</span>}
                {!hasReceipt.has(r.id) && <Flag tone="warn">No receipt yet</Flag>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(recent ?? []).length > 0 && (
        <section className="mt-10">
          <h2 className={sectionTitle}>Recently paid</h2>
          <ul className="mt-3 grid gap-1.5 text-sm">
            {(recent ?? []).map((p) => (
              <li key={p.request_id as string} className="flex flex-wrap gap-x-3">
                <span className={`font-mono text-xs ${faint}`}>{shortDate(p.paid_on as string)}</span>
                <span>{names[p.payee_id as string]}</span>
                <span className="font-mono tabular-nums">{money(Number(p.amount))}</span>
                <span className={muted}>{PAYOUT_METHODS.find((m) => m.key === p.method)?.label}{p.reference ? ` · ${p.reference}` : ""}</span>
                <Link href={`/portal/purchases/${p.request_id}`} className={linkCls}>{reqTitle.get(p.request_id as string) ?? "Open"}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
