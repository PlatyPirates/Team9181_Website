"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { categoryPath, frac, locHex, partHref, qty, shortDate, treeOrder, when, type Category, type Location, type MoveReply, type PartRow, type SpecField } from "@/lib/inventory";
import { downloadCsv, errMsg, rpc, sb } from "@/lib/inventory-client";
import type { Build } from "./Builds";
import { InvPage, useInv } from "./shell";
import {
  Empty, ErrorLine, LocChip, LowBadge, Loading, PartLine, QuickPlusMinus, Sheet, StockNum, Thumb, Toaster, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted, th,
} from "./ui";

interface Filters {
  specs: Record<string, string[]>;
  ranges: Record<string, [string, string]>;
  bools: Record<string, boolean>;
  in_stock?: boolean; low?: boolean; consumable?: boolean; location?: string; vendor?: string; q?: string;
}

/** Filters live in the URL (shareable), but the browser reads them and asks Supabase for rows. */
function readUrl(sp: URLSearchParams): { cat: string | null; f: Filters; sort: string; desc: boolean } {
  const f: Filters = { specs: {}, ranges: {}, bools: {} };
  sp.forEach((v, k) => {
    if (k.startsWith("s.")) f.specs[k.slice(2)] = v.split("|").filter(Boolean);
    else if (k.startsWith("r.")) { const [a = "", b = ""] = v.split("~"); f.ranges[k.slice(2)] = [a, b]; }
    else if (k.startsWith("b.")) f.bools[k.slice(2)] = v === "1";
  });
  if (sp.get("stock") === "1") f.in_stock = true;
  if (sp.get("low") === "1") f.low = true;
  if (sp.get("cons") === "1") f.consumable = true;
  if (sp.get("loc")) f.location = sp.get("loc")!;
  if (sp.get("vendor")) f.vendor = sp.get("vendor")!;
  if (sp.get("q")) f.q = sp.get("q")!;
  return { cat: sp.get("cat"), f, sort: sp.get("sort") ?? "name", desc: sp.get("desc") === "1" };
}

function writeUrl(cat: string | null, f: Filters, sort: string, desc: boolean) {
  const sp = new URLSearchParams();
  if (cat) sp.set("cat", cat);
  for (const [k, v] of Object.entries(f.specs)) if (v.length) sp.set(`s.${k}`, v.join("|"));
  for (const [k, [a, b]] of Object.entries(f.ranges)) if (a || b) sp.set(`r.${k}`, `${a}~${b}`);
  for (const [k, v] of Object.entries(f.bools)) sp.set(`b.${k}`, v ? "1" : "0");
  if (f.in_stock) sp.set("stock", "1");
  if (f.low) sp.set("low", "1");
  if (f.consumable) sp.set("cons", "1");
  if (f.location) sp.set("loc", f.location);
  if (f.vendor) sp.set("vendor", f.vendor);
  if (f.q) sp.set("q", f.q);
  if (sort !== "name") sp.set("sort", sort);
  if (desc) sp.set("desc", "1");
  // replaceState: no server round trip, and useSearchParams stays in sync.
  window.history.replaceState(null, "", `/portal/inventory/parts${sp.size ? `?${sp}` : ""}`);
}

export default function Parts() {
  const { catalog, can, ready, counts: counts0 } = useInv();
  const sp = useSearchParams();
  const { cat, f, sort, desc } = useMemo(() => readUrl(new URLSearchParams(sp.toString())), [sp]);
  const cats = useMemo(() => catalog?.categories ?? [], [catalog]);
  const current = cats.find((c) => c.id === cat) ?? null;
  const children = cats.filter((c) => c.parent_id === (cat ?? null)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const path = categoryPath(cats, cat);
  const [counts, setCounts] = useState<Record<string, { parts: number; low: number }>>({});
  const [favs, setFavs] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!ready) return;
    rpc<Record<string, { parts: number; low: number }>>("inv_category_counts").then(setCounts).catch(() => {});
    sb().from("inv_favorites").select("category_id").not("category_id", "is", null)
      .then(({ data }) => setFavs(new Set((data ?? []).map((d) => d.category_id as string))));
  }, [ready]);

  const star = async (id: string) => {
    const on = !favs.has(id);
    setFavs((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
    const client = sb();
    const { data: u } = await client.auth.getUser();
    if (on) await client.from("inv_favorites").insert({ member_id: u.user!.id, category_id: id });
    else await client.from("inv_favorites").delete().eq("member_id", u.user!.id).eq("category_id", id);
  };

  // Browse by location: ?loc= picks one, its sub-locations show as tiles above the parts kept there.
  const locs = useMemo(() => catalog?.locations ?? [], [catalog]);
  const curLoc = !cat && f.location ? locs.find((l) => l.id === f.location) ?? null : null;
  const locPath: Location[] = [];
  for (let l = curLoc; l && locPath.length < 8; l = l.parent_id ? locs.find((x) => x.id === l!.parent_id) ?? null : null) locPath.unshift(l);
  const top = !cat && !f.low && !f.location && !f.vendor && !f.q;
  const by: By = top ? BYS.find((b) => b.key === sp.get("by"))?.key ?? "cat" : curLoc ? "loc" : "cat";
  const link = "text-[color:var(--p-accent)] underline";

  // Show the table for any chosen category (its whole subtree) or for a top-level filter like Low stock.
  const showTable = !top;
  return (
    <InvPage eyebrow="Parts" title={current?.name ?? curLoc?.name ?? (f.low ? "Low stock" : "Parts")} wide
      sub={curLoc ? <nav aria-label="Location path" className="flex flex-wrap gap-1 text-sm">
        <Link href="/portal/inventory/parts?by=loc" className={link}>All locations</Link>
        {locPath.map((l) => <span key={l.id}> › <Link href={`/portal/inventory/parts?loc=${l.id}`} className={link}>{l.code}</Link></span>)}
      </nav> : <nav aria-label="Category path" className="flex flex-wrap gap-1 text-sm">
        <Link href="/portal/inventory/parts" className={link}>All categories</Link>
        {path.map((c) => <span key={c.id}> › <Link href={`/portal/inventory/parts?cat=${c.id}`} className={link}>{c.name}</Link></span>)}
      </nav>}
      actions={can("add_parts") ? <Link href={`/portal/inventory/new${cat ? `?cat=${cat}` : ""}`} className={`${btnCta} hidden md:inline-block`}>+ New part</Link> : undefined}>
      {top && (
        <div className="mb-4 flex flex-wrap items-center gap-1" role="tablist" aria-label="Browse by">
          <span className={`mr-1 text-sm ${muted}`}>Browse by</span>
          {BYS.map((b) => (
            <Link key={b.key} href={b.key === "cat" ? "/portal/inventory/parts" : `/portal/inventory/parts?by=${b.key}`} replace scroll={false}
              role="tab" aria-selected={by === b.key}
              className={`rounded-full px-3 py-1.5 text-sm no-underline ${by === b.key ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border border-[color:var(--p-border-strong)] text-[color:var(--p-text)]"}`}>
              {b.label}{b.key === "req" && counts0.requests > 0 ? ` (${counts0.requests})` : ""}</Link>
          ))}
        </div>
      )}
      {by === "cat" && children.length > 0 && (
        <div className={tiles}>
          {children.map((c) => (
            <div key={c.id} className={`${card} relative p-3`}>
              <Link href={`/portal/inventory/parts?cat=${c.id}`} className="block no-underline">
                <div className="text-2xl" aria-hidden>{c.icon ?? "▦"}</div>
                <div className="mt-1 font-semibold leading-tight text-[color:var(--p-text)]">{c.name}</div>
                <div className="mt-0.5 text-xs text-[color:var(--p-text-muted)]">
                  {counts[c.id]?.parts ?? "–"} parts{counts[c.id]?.low ? <b className="text-[#b45309]"> · {counts[c.id]!.low} low</b> : ""}
                </div>
              </Link>
              <button type="button" onClick={() => star(c.id)} aria-pressed={favs.has(c.id)} aria-label={favs.has(c.id) ? "Unstar category" : "Star category"}
                className="absolute right-2 top-2 text-lg text-[#c9a24b]">{favs.has(c.id) ? "★" : "☆"}</button>
            </div>
          ))}
        </div>
      )}
      {by === "loc" && <LocTiles locs={locs} parent={curLoc?.id ?? null} top={top} />}
      {by === "build" && <BuildTiles />}
      {by === "req" && <RequestTiles />}
      {showTable && <div className={curLoc && locs.some((l) => l.parent_id === curLoc.id) ? "mt-4" : ""}>
        <PartsTable key={cat ?? `loc-${f.location ?? "all"}`} cat={current} f={f} sort={sort} desc={desc} /></div>}
      {by === "cat" && !showTable && !children.length && ready && <Empty>No categories yet. A Lead adds them in Settings.</Empty>}
      {can("add_parts") && <NewPartFab href={`/portal/inventory/new${cat ? `?cat=${cat}` : ""}`} />}
    </InvPage>
  );
}

type By = "cat" | "loc" | "build" | "req";
const BYS: { key: By; label: string }[] = [
  { key: "cat", label: "Category" }, { key: "loc", label: "Location" }, { key: "build", label: "Build" }, { key: "req", label: "Request" },
];
const tiles = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5";
const tileName = "mt-1 font-semibold leading-tight text-[color:var(--p-text)]";
const tileSub = "mt-0.5 text-xs text-[color:var(--p-text-muted)]";

/** Sub-locations of `parent` (or the top-level rooms). Tapping one lists the parts kept there. */
function LocTiles({ locs, parent, top }: { locs: Location[]; parent: string | null; top: boolean }) {
  const kids = locs.filter((l) => l.parent_id === parent).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  if (!kids.length) return top ? <Empty>No locations yet.</Empty> : null;
  return (
    <div className={tiles}>
      {kids.map((l) => {
        const inside = locs.filter((x) => x.parent_id === l.id).length;
        return (
          <Link key={l.id} href={`/portal/inventory/parts?loc=${l.id}`} className={`${card} block overflow-hidden p-3 no-underline`}
            style={{ borderLeft: `6px solid ${locHex(l.eff_color ?? l.color)}` }}>
            <div className="font-mono text-sm font-bold text-[color:var(--p-text)]">{l.code}</div>
            <div className={tileName}>{l.name}</div>
            {inside > 0 && <div className={tileSub}>{inside} inside</div>}
          </Link>
        );
      })}
    </div>
  );
}

/** Open builds; each opens its build page with the parts reserved for it. */
function BuildTiles() {
  const { ready } = useInv();
  const [rows, setRows] = useState<Build[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (ready) rpc<Build[]>("inv_builds_view").then((r) => setRows(r.filter((b) => b.status === "open"))).catch((e) => setErr(errMsg(e))); }, [ready]);
  if (err) return <ErrorLine>{err}</ErrorLine>;
  if (!rows) return <Loading />;
  if (!rows.length) return <Empty>No open builds. <Link href="/portal/inventory/builds">Start one on Builds.</Link></Empty>;
  return (
    <div className={tiles}>
      {rows.map((b) => (
        <Link key={b.id} href={`/portal/inventory/builds/${b.id}`} className={`${card} block p-3 no-underline`}>
          <div className="text-2xl" aria-hidden>🛠</div>
          <div className={tileName}>{b.name}</div>
          <div className={tileSub}>{[b.subteam, `${b.parts} part${b.parts === 1 ? "" : "s"}`, b.due_on && `due ${shortDate(b.due_on)}`].filter(Boolean).join(" · ")}</div>
        </Link>
      ))}
    </div>
  );
}

/** Edit and new-part requests still waiting; each opens its part (or the Requests page for a new part). */
function RequestTiles() {
  const { ready } = useInv();
  const [rows, setRows] = useState<{ id: string; code: string | null; name: string; part_id: string | null; who: string | null; requested_at: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (ready) rpc<NonNullable<typeof rows>>("inv_requests", { p_status: "pending" }).then(setRows).catch((e) => setErr(errMsg(e))); }, [ready]);
  if (err) return <ErrorLine>{err}</ErrorLine>;
  if (!rows) return <Loading />;
  if (!rows.length) return <Empty>No requests waiting.</Empty>;
  return (
    <div className={tiles}>
      {rows.map((r) => (
        <Link key={r.id} href={r.part_id && r.code ? partHref(r.code) : "/portal/inventory/requests"} className={`${card} block p-3 no-underline`}>
          <div className="text-2xl" aria-hidden>{r.part_id ? "✎" : "＋"}</div>
          <div className={tileName}>{r.name}</div>
          <div className={tileSub}>{[r.part_id ? "Edit" : "New part", r.who, when(r.requested_at)].filter(Boolean).join(" · ")}</div>
        </Link>
      ))}
    </div>
  );
}

function PartsTable({ cat, f, sort, desc }: { cat: Category | null; f: Filters; sort: string; desc: boolean }) {
  const { catalog, can } = useInv();
  const [rows, setRows] = useState<PartRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [view, setView] = useState<"cards" | "table">("cards");
  const fields: SpecField[] = useMemo(() => cat?.fields ?? [], [cat]);
  const hideKey = `inv-cols-${cat?.id ?? "all"}`;
  // Rows load in the browser, so the columns never render on the server: reading localStorage here is safe.
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { return new Set(typeof window === "undefined" ? [] : JSON.parse(localStorage.getItem(hideKey) ?? "[]") as string[]); } catch { return new Set(); }
  });
  const cols = fields.filter((x) => x.in_table !== false && !hidden.has(x.key));
  const fJson = JSON.stringify(f);

  const fetchPage = useCallback(async (offset: number) => {
    const filters = JSON.parse(fJson) as Filters;
    return rpc<{ rows: PartRow[]; total: number }>("inv_parts_page", {
      p_category: cat?.id ?? null, p_filters: filters, p_sort: sort, p_desc: desc, p_offset: offset, p_limit: 50,
    });
  }, [cat?.id, fJson, sort, desc]);

  useEffect(() => {
    let live = true;
    fetchPage(0).then((r) => { if (live) { setRows(r.rows); setTotal(r.total); setErr(null); } }).catch((e) => live && setErr(errMsg(e)));
    if (cat) rpc<Record<string, Record<string, number>>>("inv_filter_counts", { p_category: cat.id, p_filters: JSON.parse(fJson) })
      .then((c) => live && setCounts(c)).catch(() => {});
    return () => { live = false; };
  }, [fetchPage, cat, fJson]);

  const set = (next: Partial<Filters>, s = sort, d = desc) => writeUrl(cat?.id ?? null, { ...f, ...next }, s, d);
  const sortBy = (key: string) => (sort === key ? set({}, key, !desc) : set({}, key, false));
  const more = async () => {
    try { const r = await fetchPage(rows?.length ?? 0); setRows((x) => [...(x ?? []), ...r.rows]); } catch (e) { setErr(errMsg(e)); }
  };
  const patch = (id: string, r: MoveReply) => setRows((x) => x?.map((p) => (p.id === id ? { ...p, ...r } : p)) ?? null);
  const exportCsv = async () => {
    const all: PartRow[] = [];
    for (let off = 0; off < total && off < 5000; off += 200) {
      const r = await rpc<{ rows: PartRow[] }>("inv_parts_page", { p_category: cat?.id ?? null, p_filters: f, p_sort: sort, p_desc: desc, p_offset: off, p_limit: 200 });
      all.push(...r.rows);
    }
    const vendor = new Map((catalog?.vendors ?? []).map((v) => [v.id, v.name]));
    downloadCsv(`${cat?.name ?? "parts"}.csv`, [
      ["Code", "Name", "Size", "Available", "On hand", "Allocated", "Minimum", "Location", ...fields.map((x) => x.label), "Vendor", "Price"],
      ...all.map((p) => [p.code, p.name, p.size_line, p.available, p.on_hand, p.allocated, p.min_qty, p.loc?.code,
        ...fields.map((x) => p.specs[x.key] ?? p.size[x.key] ?? ""), p.vendor_id ? vendor.get(p.vendor_id) : "", p.price]),
    ]);
  };
  const activeCount = Object.values(f.specs).filter((v) => v.length).length + Object.values(f.ranges).filter(([a, b]) => a || b).length
    + Object.keys(f.bools).length + [f.in_stock, f.low, f.consumable, f.location, f.vendor].filter(Boolean).length;

  const panel = <FilterPanel fields={fields} f={f} counts={counts} set={set} hidden={hidden} setHidden={(h) => { setHidden(h); localStorage.setItem(hideKey, JSON.stringify([...h])); }} />;
  return (
    <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-[260px_1fr]">
      <Toaster onUndone={() => fetchPage(0).then((r) => setRows(r.rows))} />
      <aside className={`${card} hidden self-start p-4 md:block`}>{panel}</aside>
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold">{rows ? `${total} part${total === 1 ? "" : "s"}` : "Parts"}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={`${btnGhost} md:hidden`} onClick={() => setSheet(true)}>Filter{activeCount ? ` (${activeCount})` : ""}</button>
            <select aria-label="Sort" value={`${sort}${desc ? ":d" : ""}`} className={`${inputCls} w-auto md:hidden`}
              onChange={(e) => { const [s, d] = e.target.value.split(":d"); set({}, s!, d !== undefined); }}>
              <option value="name">Sort: Name</option><option value="available">Sort: Stock (low first)</option><option value="available:d">Sort: Stock (high first)</option>
              <option value="location">Sort: Location</option>
              {fields.map((x) => <option key={x.key} value={`spec:${x.key}`}>Sort: {x.label}</option>)}
            </select>
            <span className="inline-flex overflow-hidden rounded border border-[color:var(--p-border-strong)] md:hidden" role="group" aria-label="View">
              {(["cards", "table"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                  className={`px-3 py-1.5 text-xs ${view === v ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : ""}`}>{v === "cards" ? "Cards" : "Table"}</button>
              ))}
            </span>
            {can("export") && rows && rows.length > 0 && <button type="button" className={btnSmall} onClick={exportCsv}>Export CSV</button>}
          </div>
        </div>
        <ErrorLine>{err}</ErrorLine>
        {!rows ? <Loading /> : rows.length === 0 ? <Empty>No parts match. Try removing a filter.</Empty> : (
          <>
            <div className={`${view === "cards" ? "" : "hidden"} ${card} divide-y divide-[color:var(--p-border)] px-3 md:hidden`}>
              {rows.map((p) => <PartLine key={p.id} p={p} />)}
            </div>
            <div className={`${view === "table" ? "" : "hidden"} ${card} min-w-0 overflow-x-auto md:block`}>
              <table className="w-full sm:min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[color:var(--p-border-strong)]">
                    <SortTh label="Name" k="name" sort={sort} desc={desc} onSort={sortBy} sticky />
                    <SortTh label="Available" k="available" sort={sort} desc={desc} onSort={sortBy} />
                    <SortTh label="Location" k="location" sort={sort} desc={desc} onSort={sortBy} />
                    {cols.map((x) => <SortTh key={x.key} label={x.label} k={`spec:${x.key}`} sort={sort} desc={desc} onSort={sortBy} />)}
                    <th className={th}><span className="sr-only">Stock</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-[color:var(--p-border)] hover:bg-[color:var(--p-hint-bg)]">
                      <td className="sticky left-0 z-[1] w-32 max-w-32 bg-[color:var(--p-surface)] px-2 py-2 shadow-[1px_0_0_var(--p-border)] sm:w-auto sm:max-w-none sm:px-3">
                        <div className="flex items-center gap-2">
                          {p.photo && <span className="shrink-0"><Thumb path={p.photo} size={32} /></span>}
                          <div className="min-w-0">
                            <Link href={partHref(p.code)} className="line-clamp-2 break-words text-xs font-semibold leading-tight text-[color:var(--p-text)] sm:line-clamp-none sm:text-sm">{p.name}</Link>
                            <span className="block truncate text-[0.68rem] text-[color:var(--p-text-muted)] sm:text-xs">{p.ipn || p.size_line || p.code}</span>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2"><StockNum p={p} /> <LowBadge level={p.low_level} /></td>
                      <td className="px-3 py-2"><LocChip loc={p.loc} extra={p.more_locs} /></td>
                      {cols.map((x) => <td key={x.key} className="whitespace-nowrap px-3 py-2">{fmtSpec(x, p.specs[x.key] ?? p.size[x.key])}</td>)}
                      <td className="px-3 py-2"><QuickPlusMinus p={p} onDone={(r) => patch(p.id, r)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length < total && (
              <div className="mt-3 text-center text-sm">
                <span className={muted}>Showing {rows.length} of {total} · </span>
                <button type="button" onClick={more} className="font-semibold text-[color:var(--p-accent)] underline">Load more</button>
              </div>
            )}
          </>
        )}
      </div>
      {sheet && <Sheet title="Filter" onClose={() => setSheet(false)}>{panel}<button type="button" className={`${btnCta} mt-4 w-full`} onClick={() => setSheet(false)}>Show {total} parts</button></Sheet>}
    </div>
  );
}

const fmtSpec = (x: SpecField, v: unknown) => {
  if (v == null || v === "") return <span className="text-[color:var(--p-text-faint)]">–</span>;
  if (x.type === "bool") return String(v) === "true" ? "Yes" : "No";
  // Inches read as fractions, like the size line (0.5 → 1/2).
  if (x.type === "number") return <span className="font-mono">{/^in/i.test(x.unit ?? "") ? frac(v) : qty(Number(v))}{x.unit ? ` ${x.unit}` : ""}</span>;
  return String(v);
};

function SortTh({ label, k, sort, desc, onSort, sticky }: { label: string; k: string; sort: string; desc: boolean; onSort: (k: string) => void; sticky?: boolean }) {
  const on = sort === k;
  return (
    <th className={`${th} ${sticky ? "sticky left-0 z-10 bg-[color:var(--p-surface)]" : ""}`} aria-sort={on ? (desc ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className="font-mono uppercase tracking-[0.14em]">
        {label}{on ? (desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
}

function FilterPanel({ fields, f, counts, set, hidden, setHidden }: {
  fields: SpecField[]; f: Filters; counts: Record<string, Record<string, number>>; set: (n: Partial<Filters>) => void;
  hidden: Set<string>; setHidden: (h: Set<string>) => void;
}) {
  const { catalog } = useInv();
  const [q, setQ] = useState(f.q ?? "");
  useEffect(() => {
    const t = setTimeout(() => { if ((f.q ?? "") !== q) set({ q: q || undefined }); }, 400);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (key: string, v: string) => {
    const cur = f.specs[key] ?? [];
    set({ specs: { ...f.specs, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] } });
  };
  const locs = treeOrder(catalog?.locations ?? []);
  const vendorName = new Map((catalog?.vendors ?? []).map((v) => [v.id, v.name]));
  const group = "border-t border-[color:var(--p-border)] py-3";
  return (
    <div className="text-sm">
      <h3 className="font-display text-lg font-bold">Filter</h3>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words in name or tags" className={`${inputCls} mt-2`} aria-label="Filter by words" />
      {fields.map((x) => {
        const c = counts[x.key] ?? {};
        if (x.type === "number") {
          const [a, b] = f.ranges[x.key] ?? ["", ""];
          return (
            <div key={x.key} className={group}>
              <div className={monoLabel}>{x.label}{x.unit ? ` (${x.unit})` : ""}</div>
              <div className="mt-1 flex gap-2">
                <input inputMode="decimal" defaultValue={a} placeholder="Min" aria-label={`${x.label} min`} className={inputCls}
                  onBlur={(e) => set({ ranges: { ...f.ranges, [x.key]: [e.target.value.trim(), b] } })} />
                <input inputMode="decimal" defaultValue={b} placeholder="Max" aria-label={`${x.label} max`} className={inputCls}
                  onBlur={(e) => set({ ranges: { ...f.ranges, [x.key]: [a, e.target.value.trim()] } })} />
              </div>
            </div>
          );
        }
        if (x.type === "bool") {
          const v = f.bools[x.key];
          return (
            <div key={x.key} className={group}>
              <div className={monoLabel}>{x.label}</div>
              <div className="mt-1 flex gap-1">
                {[["Any", undefined], ["Yes", true], ["No", false]].map(([l, val]) => (
                  <button key={String(l)} type="button" aria-pressed={v === val}
                    onClick={() => { const b = { ...f.bools }; if (val === undefined) delete b[x.key]; else b[x.key] = val as boolean; set({ bools: b }); }}
                    className={`rounded px-2 py-1 text-xs ${v === val ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border border-[color:var(--p-border)]"}`}>{String(l)}</button>
                ))}
              </div>
            </div>
          );
        }
        const choices = Array.from(new Set([...(x.choices ?? []), ...Object.keys(c)]));
        if (!choices.length) return null;
        return (
          <fieldset key={x.key} className={group}>
            <legend className={monoLabel}>{x.label}</legend>
            {choices.map((v) => {
              const n = c[v] ?? 0;
              const on = (f.specs[x.key] ?? []).includes(v);
              return (
                <label key={v} className={`flex items-center gap-2 py-0.5 ${!n && !on ? "opacity-45" : ""}`}>
                  <input type="checkbox" checked={on} disabled={!n && !on} onChange={() => toggle(x.key, v)} />
                  <span className="flex-1">{v}</span><span className="font-mono text-xs text-[color:var(--p-text-faint)]">{n}</span>
                </label>
              );
            })}
          </fieldset>
        );
      })}
      <div className={group}>
        <div className={monoLabel}>Stock</div>
        <label className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={!!f.in_stock} onChange={(e) => set({ in_stock: e.target.checked || undefined })} /> In stock only</label>
        <label className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={!!f.low} onChange={(e) => set({ low: e.target.checked || undefined })} /> Low stock</label>
        <label className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={!!f.consumable} onChange={(e) => set({ consumable: e.target.checked || undefined })} /> Consumable</label>
      </div>
      <div className={group}>
        <label className="grid gap-1"><span className={monoLabel}>Location</span>
          <select value={f.location ?? ""} onChange={(e) => set({ location: e.target.value || undefined })} className={inputCls}>
            <option value="">Any location</option>
            {locs.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}{counts._location?.[l.id] ? ` (${counts._location[l.id]})` : ""}</option>)}
          </select>
        </label>
        <label className="mt-2 grid gap-1"><span className={monoLabel}>Vendor</span>
          <select value={f.vendor ?? ""} onChange={(e) => set({ vendor: e.target.value || undefined })} className={inputCls}>
            <option value="">Any vendor</option>
            {Object.entries(counts._vendor ?? {}).map(([id, n]) => <option key={id} value={id}>{vendorName.get(id) ?? "Vendor"} ({n})</option>)}
            {f.vendor && !counts._vendor?.[f.vendor] && <option value={f.vendor}>{vendorName.get(f.vendor) ?? "Vendor"}</option>}
          </select>
        </label>
      </div>
      {fields.length > 0 && (
        <details className={group}>
          <summary className={`${monoLabel} cursor-pointer`}>Columns</summary>
          {fields.filter((x) => x.in_table !== false).map((x) => (
            <label key={x.key} className="flex items-center gap-2 py-0.5">
              <input type="checkbox" checked={!hidden.has(x.key)} onChange={(e) => { const h = new Set(hidden); if (e.target.checked) h.delete(x.key); else h.add(x.key); setHidden(h); }} /> {x.label}
            </label>
          ))}
        </details>
      )}
      <button type="button" className={`${btnSmall} mt-2`} onClick={() => set({ specs: {}, ranges: {}, bools: {}, in_stock: undefined, low: undefined, consumable: undefined, location: undefined, vendor: undefined, q: undefined })}>Clear filters</button>
    </div>
  );
}

/** Phone "+ New part" button. Tucks into the right edge while scrolling down (a small tab stays
 *  visible and still works), comes back on scrolling up. A spacer lets the last rows scroll above it. */
function NewPartFab({ href }: { href: string }) {
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setTucked(y > last && y > 80);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <>
      <div aria-hidden className="h-20 md:hidden" />
      <Link href={href} aria-label="New part" onFocus={() => setTucked(false)}
        className={`fixed bottom-24 right-4 z-30 grid size-14 place-items-center rounded-full bg-[color:var(--p-cta-bg)] text-3xl font-bold text-[color:var(--p-cta-text)] no-underline shadow-lg transition-transform duration-200 motion-reduce:transition-none md:hidden ${
          tucked ? "translate-x-[calc(100%-0.25rem)] opacity-80" : ""}`}>+</Link>
    </>
  );
}
