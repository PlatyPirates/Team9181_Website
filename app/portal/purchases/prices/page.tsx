import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { requirePur, waitingCounts } from "@/lib/purchases-server";
import { money, priceSummary, ref, shortDate, type PricePoint } from "@/lib/purchases";
import { Empty, Flag, PageHead, PurNav, btnCta, btnGhost, faint, inputBase, linkCls, muted, panel, sectionTitle } from "../_components/ui";

export const metadata: Metadata = { title: "Prices · Purchases" };

type Recent = Pick<PricePoint, "line_id" | "request_id" | "num" | "item" | "part_no" | "unit_price" | "qty" | "vendor_id" | "vendor_name" | "bought_on">;

/** Price over time, oldest to newest. Only drawn with three or more purchases. */
function Trend({ points }: { points: PricePoint[] }) {
  const pts = [...points].sort((a, b) => a.bought_on.localeCompare(b.bought_on) || a.num - b.num);
  if (pts.length < 3) return null;
  const W = 220, H = 48, pad = 4;
  const lo = Math.min(...pts.map((p) => p.unit_price)), hi = Math.max(...pts.map((p) => p.unit_price));
  const x = (i: number) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
  const y = (v: number) => (hi === lo ? H / 2 : H - pad - ((v - lo) * (H - 2 * pad)) / (hi - lo));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.unit_price).toFixed(1)}`).join(" ");
  return (
    <figure className="m-0">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price trend from ${money(pts[0].unit_price)} to ${money(pts[pts.length - 1].unit_price)}`}>
        <path d={d} fill="none" stroke="var(--p-accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {pts.map((p, i) => <circle key={p.line_id} cx={x(i)} cy={y(p.unit_price)} r={2.5} fill="var(--p-accent)"><title>{`${shortDate(p.bought_on, true)}: ${money(p.unit_price)}`}</title></circle>)}
      </svg>
      <figcaption className={`font-mono text-[0.6rem] ${faint}`}>{shortDate(pts[0].bought_on, true)} → {shortDate(pts[pts.length - 1].bought_on, true)}</figcaption>
    </figure>
  );
}

export default async function Prices({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requirePur("/portal/purchases/prices");
  const q = ((await searchParams).q ?? "").trim().slice(0, 200);
  const sb = await createClient();
  const [waiting, found, recent] = await Promise.all([
    waitingCounts(),
    q ? sb.rpc("pur_price_lookup", { p_part: q, p_name: q, p_exclude: null, p_limit: 200 }).then((x) => (x.data ?? []) as PricePoint[]) : Promise.resolve([] as PricePoint[]),
    q ? Promise.resolve([] as Recent[]) : sb.rpc("pur_recent_prices", { p_limit: 60 }).then((x) => (x.data ?? []) as Recent[]),
  ]);
  const points = found.map((p) => ({ ...p, unit_price: Number(p.unit_price), qty: Number(p.qty) }));
  const byPart = points.filter((p) => p.match === "part");
  const bySimilar = points.filter((p) => p.match === "name");
  const th = "py-1.5 pr-2";
  const head = "border-b border-[color:var(--p-border-strong)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]";

  const group = (title: string, list: PricePoint[]) => {
    if (!list.length) return null;
    const s = priceSummary(list);
    const bought = list.filter((p) => p.kind === "bought");
    const high = bought.length ? Math.max(...bought.map((p) => p.unit_price)) : null;
    return (
      <section className={`${panel} mt-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className={sectionTitle}>{title}</h2>
            {s.last ? (
              <p className="mt-1 text-sm">
                Last <b className="font-mono">{money(s.last.unit_price)}</b> at {s.last.vendor_name ?? "unknown vendor"}, {shortDate(s.last.bought_on, true)}
                {s.low && <> · lowest <b className="font-mono">{money(s.low.unit_price)}</b> at {s.low.vendor_name ?? "unknown vendor"}</>}
                {high != null && s.low && high > s.low.unit_price && <> · highest <span className="font-mono">{money(high)}</span></>}
                <span className={muted}> · bought {bought.length} time{bought.length === 1 ? "" : "s"}</span>
              </p>
            ) : <p className={`mt-1 text-sm ${muted}`}>Only quotes so far, nothing ordered yet.</p>}
          </div>
          <Trend points={bought} />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead><tr className={head}>
              <th className={th}>Date</th><th className={th}>Item</th><th className={th}>Vendor</th>
              <th className={`${th} text-right`}>Each</th><th className={`${th} text-right`}>Qty</th><th className="py-1.5">Purchase</th>
            </tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.line_id} className={`border-b border-[color:var(--p-border)] ${p.kind === "quote" ? "opacity-60" : ""}`}>
                  <td className="py-1.5 pr-2 font-mono text-xs">{shortDate(p.bought_on, true)}</td>
                  <td className="py-1.5 pr-2">{p.item}{p.part_no && <span className={`ml-2 font-mono text-xs ${faint}`}>{p.part_no}</span>}</td>
                  <td className="py-1.5 pr-2">{p.vendor_id ? <Link href={`/portal/purchases/vendors/${p.vendor_id}`} className={linkCls}>{p.vendor_name}</Link> : <span className={faint}>–</span>}</td>
                  <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{money(p.unit_price)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{p.qty}</td>
                  <td className="py-1.5">
                    <Link href={`/portal/purchases/${p.request_id}`} className={`font-mono text-xs ${linkCls}`}>{ref(p.num)}</Link>
                    {p.kind === "quote" && <span className="ml-2"><Flag tone="info">Quote</Flag></span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  return (
    <main className="mx-auto max-w-[1100px] px-6 py-10">
      <PageHead eyebrowText="BUY · Prices" title="Prices">
        What the team paid before, from past orders. Search a part number or an item name.
      </PageHead>
      <PurNav active="prices" can={ctx.can} waiting={waiting} />

      <form method="get" className="mt-6 flex flex-wrap items-center gap-2" role="search">
        <input name="q" defaultValue={q} placeholder="Part number or item, e.g. REV-21-1650 or NEO motor" aria-label="Part number or item"
          className={`${inputBase} min-w-0 flex-1 sm:max-w-md`} />
        <button type="submit" className={btnCta}>Look up</button>
        {q && <Link href="/portal/purchases/prices" className={btnGhost}>Clear</Link>}
        {q && points.length > 0 && <a href={`/portal/purchases/prices/export?q=${encodeURIComponent(q)}`} className={`text-xs ${muted} underline`}>Download CSV</a>}
      </form>

      {q ? (
        points.length ? (
          <>
            {group(byPart.length ? `Part ${byPart[0].part_no ?? q}` : `Items like “${q}”`, byPart.length ? byPart : bySimilar)}
            {byPart.length > 0 && group("Similar items", bySimilar)}
          </>
        ) : <div className="mt-6"><Empty>Nothing bought matches &ldquo;{q}&rdquo; yet. Try fewer words, or the part number.</Empty></div>
      ) : (
        <section className="mt-6">
          <h2 className={sectionTitle}>Recently bought</h2>
          {recent.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead><tr className={head}>
                  <th className={th}>Date</th><th className={th}>Item</th><th className={th}>Vendor</th>
                  <th className={`${th} text-right`}>Each</th><th className={`${th} text-right`}>Qty</th><th className="py-1.5">Purchase</th>
                </tr></thead>
                <tbody>
                  {recent.map((p) => (
                    <tr key={p.line_id} className="border-b border-[color:var(--p-border)]">
                      <td className="py-1.5 pr-2 font-mono text-xs">{shortDate(p.bought_on, true)}</td>
                      <td className="py-1.5 pr-2">
                        <Link href={`/portal/purchases/prices?q=${encodeURIComponent(p.part_no || p.item)}`} className={linkCls}>{p.item}</Link>
                        {p.part_no && <span className={`ml-2 font-mono text-xs ${faint}`}>{p.part_no}</span>}
                      </td>
                      <td className="py-1.5 pr-2">{p.vendor_id ? <Link href={`/portal/purchases/vendors/${p.vendor_id}`} className={linkCls}>{p.vendor_name}</Link> : <span className={faint}>–</span>}</td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{money(Number(p.unit_price))}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums">{Number(p.qty)}</td>
                      <td className="py-1.5"><Link href={`/portal/purchases/${p.request_id}`} className={`font-mono text-xs ${linkCls}`}>{ref(p.num)}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="mt-3"><Empty>Prices show up here once purchases are ordered.</Empty></div>}
        </section>
      )}
    </main>
  );
}
