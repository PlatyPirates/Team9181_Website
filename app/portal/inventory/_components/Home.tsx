"use client";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CARD_TYPES, cardKey, locHref, money, partHref, qty, shortDate, signed, treeOrder, when, type Card, type CardType, type MoveReply, type PartRow } from "@/lib/inventory";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { fetchOrders, left, nextDue, notChecked, statusText, type Req } from "./orders-data";
import { InvPage, useInv } from "./shell";
import { SearchBox } from "./Search";
import { Empty, ErrorLine, Loading, PartLine, QuickPlusMinus, Sheet, Toaster, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted } from "./ui";

type Data = Record<string, unknown>;
interface Dash { cards: Card[]; data: Data }

/** 1 column on a phone, 2 from `md`, 3 from `xl`. */
const WIDE = ["(min-width: 48rem)", "(min-width: 80rem)"];
const useColumns = () => useSyncExternalStore(
  (on) => { const qs = WIDE.map((q) => window.matchMedia(q)); qs.forEach((q) => q.addEventListener("change", on)); return () => qs.forEach((q) => q.removeEventListener("change", on)); },
  () => 1 + WIDE.filter((q) => window.matchMedia(q).matches).length,
  () => 1,
);

/** Cards go in order, each to the column that's shortest so far, so a long card doesn't leave a hole beside it.
 *  Heights are judged by how many rows a card has. */
function inColumns(cards: Card[], data: Data, count: number) {
  const cols = Array.from({ length: count }, () => ({ height: 0, cards: [] as { c: Card; i: number }[] }));
  cards.forEach((c, i) => {
    const d = data[cardKey(c)], rows = Array.isArray(d) ? d.length : 1;
    const col = cols.reduce((a, b) => (b.height < a.height ? b : a));
    col.cards.push({ c, i });
    col.height += 1.5 + Math.max(1, c.type === "fav_categories" ? Math.ceil(rows / 2) : rows);
  });
  return cols;
}

/** The Active purchase orders card goes by the Orders tab's Open list, soonest first. */
async function loadDash(): Promise<Dash | null> {
  const d = await rpc<Dash | null>("inv_dashboard");
  if (!d?.cards.some((c) => c.type === "active_pos")) return d;
  // Purchases failing to answer shouldn't take the rest of the dashboard with it.
  const open = await fetchOrders("open").catch(() => null);
  if (!open) return { ...d, data: { ...d.data, active_pos: "failed" } };
  open.sort((a, b) => (nextDue(a) ?? "9999").localeCompare(nextDue(b) ?? "9999") || a.num - b.num);
  const size = d.cards.some((c) => c.type === "active_pos" && c.size === "tall") ? 10 : 5;
  return { ...d, data: { ...d.data, active_pos: open.slice(0, size), active_pos_more: open.length - Math.min(open.length, size) } };
}

export default function Home() {
  const { can, ready, catalog } = useInv();
  const [dash, setDash] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const columns = useColumns();

  const load = useCallback(() => {
    loadDash().then((d) => d && setDash(d)).catch((e) => setErr(errMsg(e)));
  }, []);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  // Quick +/- on a card updates that part's numbers in every card without a reload.
  const patch = (id: string, r: MoveReply) => setDash((d) => d && {
    ...d,
    data: Object.fromEntries(Object.entries(d.data).map(([k, v]) => [k, Array.isArray(v)
      ? v.map((x: PartRow) => (x?.id === id ? { ...x, on_hand: r.on_hand, available: r.available, allocated: r.allocated, low_level: r.low_level } : x))
      : v])),
  });

  return (
    <InvPage>
      <section className="doc-find portal-surface rounded-[18px] border border-[color:var(--f-line)] bg-[color:var(--f-bg)] px-4 py-5 text-[color:var(--f-text)] sm:px-8 sm:py-7">
        <h1 className="!m-0 font-display !text-[26px] font-extrabold leading-tight !text-[color:var(--f-title)] sm:!text-[30px]">What are you looking for?</h1>
        <SearchBox hero />
      </section>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="!m-0 font-display !text-xl font-bold text-[color:var(--t-title)]">Your dashboard</h2>
        <div className="flex flex-wrap items-center gap-2">
          {can("add_parts") && <Link href="/portal/inventory/new" className={`${btnCta} hidden md:inline-block`}>+ New part</Link>}
          <button type="button" className={btnGhost} onClick={() => setAlerts(true)}>My alerts</button>
          <button type="button" className={btnGhost} onClick={() => setEditing((e) => !e)}>{editing ? "Done" : "Edit dashboard"}</button>
        </div>
      </div>
      <Toaster onUndone={() => load()} />
      <ErrorLine>{err}</ErrorLine>
      {!dash ? <div className="mt-3"><Loading /></div> : editing ? (
        <DashEditor cards={dash.cards} locations={treeOrder(catalog?.locations ?? [])} onSaved={() => { setEditing(false); load(); }} />
      ) : dash.cards.length === 0 ? <div className="mt-3"><Empty>Your dashboard is empty. Tap Edit dashboard to add cards.</Empty></div> : (
        <div className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {inColumns(dash.cards, dash.data, columns).map((col, n) => (
            <div key={n} className="grid min-w-0 gap-4 empty:hidden">
              {col.cards.map(({ c, i }) => <DashCard key={`${cardKey(c)}-${i}`} c={c} data={dash.data[cardKey(c)]} more={c.type === "active_pos" ? Number(dash.data.active_pos_more ?? 0) : 0} onMove={patch} />)}
            </div>
          ))}
        </div>
      )}
      {alerts && <MyAlerts onClose={() => setAlerts(false)} />}
    </InvPage>
  );
}

function DashCard({ c, data, more: hidden, onMove }: { c: Card; data: unknown; /** Rows left out of the card. */ more: number; onMove: (id: string, r: MoveReply) => void }) {
  const { catalog } = useInv();
  const meta = CARD_TYPES.find((t) => t.type === c.type);
  const loc = c.type === "location" ? catalog?.locations.find((l) => l.id === c.location_id) : null;
  const title = loc ? `${loc.code} · ${loc.name}` : meta?.label ?? c.type;
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  const more: Partial<Record<CardType, string>> = {
    recent_moves: "/portal/inventory/history", low_stock: "/portal/inventory/parts?low=1", active_pos: "/portal/inventory/orders",
    pending_edits: "/portal/inventory/requests", my_allocations: "/portal/inventory/builds",
  };
  const link = loc ? locHref(loc.code) : more[c.type];
  return (
    <section className={`${card} min-w-0 overflow-hidden p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 break-words font-display text-lg font-bold text-[color:var(--p-text)]">{title}</h2>
        {link && <Link href={link} className="text-xs text-[color:var(--p-accent)] underline">See all</Link>}
      </div>
      <div className="mt-1">
        {(c.type === "recent" || c.type === "fav_parts" || c.type === "low_stock" || c.type === "location") && (
          rows.length ? (
            <div className="divide-y divide-[color:var(--p-border)]">
              {(rows as unknown as PartRow[]).map((p) => (
                <PartLine key={p.id} p={p} photos={false}
                  right={c.type === "fav_parts" || c.type === "location" ? <QuickPlusMinus p={p} onDone={(r) => onMove(p.id, r)} /> : undefined} />
              ))}
            </div>
          ) : <p className={`py-2 text-sm ${muted}`}>{c.type === "low_stock" ? "Nothing is low. 🎉" : c.type === "fav_parts" ? "Star a part to pin it here." : "Nothing yet."}</p>
        )}
        {c.type === "fav_categories" && (rows.length ? (
          <div className="grid grid-cols-2 gap-2 pt-1">
            {rows.map((x) => (
              <Link key={String(x.id)} href={`/portal/inventory/parts?cat=${x.id}`} className="min-w-0 rounded-lg border border-[color:var(--p-border)] p-2 no-underline hover:border-[color:var(--p-border-strong)]">
                <div className="truncate font-semibold text-[color:var(--p-text)]">{x.icon ? `${x.icon} ` : ""}{String(x.name)}</div>
                <div className="text-xs text-[color:var(--p-text-muted)]">{String(x.parts)} parts{Number(x.low) ? <b className="text-[#b45309]"> · {String(x.low)} low</b> : ""}</div>
              </Link>
            ))}
          </div>
        ) : <p className={`py-2 text-sm ${muted}`}>Star a category on the Parts page.</p>)}
        {c.type === "active_pos" && (rows.length ? (
          <ul className="divide-y divide-[color:var(--p-border)]">
            {(rows as unknown as Req[]).map((r) => <OpenOrder key={r.id} r={r} />)}
            {hidden > 0 && <li className="py-2 text-sm"><Link href="/portal/inventory/orders" className="text-[color:var(--p-accent)] underline">{hidden} more</Link></li>}
          </ul>
        ) : <p className={`py-2 text-sm ${muted}`}>{data === "failed" ? "Couldn't load the orders. Reload the page to try again." : "No open orders you can see."}</p>)}
        {c.type === "incoming" && (rows.length ? (
          <ul className="divide-y divide-[color:var(--p-border)]">
            {rows.map((r, i) => (
              <li key={i} className="flex justify-between gap-2 py-2 text-sm">
                <Link href={partHref(String(r.code))} className="min-w-0 truncate text-[color:var(--p-text)]">{String(r.name)}</Link>
                <span className="shrink-0 whitespace-nowrap text-[color:var(--p-text-muted)]">{qty(Number(r.qty))} · {r.expected_on ? shortDate(String(r.expected_on)) : String(r.status)}</span>
              </li>
            ))}
          </ul>
        ) : <p className={`py-2 text-sm ${muted}`}>Nothing on order for your starred parts.</p>)}
        {c.type === "my_allocations" && (rows.length ? (
          <ul className="divide-y divide-[color:var(--p-border)]">
            {rows.map((r) => (
              <li key={String(r.id)} className="py-2 text-sm">
                <div className="flex justify-between gap-2">
                  <Link href={partHref(String(r.code))} className="min-w-0 truncate font-semibold text-[color:var(--p-text)]">{String(r.name)}</Link>
                  <span className="shrink-0 font-mono">{qty(Number(r.left))}</span>
                </div>
                <div className="text-xs text-[color:var(--p-text-muted)]">{String(r.build)}{r.due_on ? ` · ${shortDate(String(r.due_on))}` : ""}
                  {Number(r.short) > 0 && <b className="text-[color:var(--p-error-text)]"> · short {qty(Number(r.short))}</b>}</div>
              </li>
            ))}
          </ul>
        ) : <p className={`py-2 text-sm ${muted}`}>No allocations. Use Allocate on a part.</p>)}
        {c.type === "recent_moves" && (rows.length ? (
          <ul className="divide-y divide-[color:var(--p-border)]">
            {rows.map((r) => (
              <li key={String(r.id)} className="flex items-baseline justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 truncate"><Link href={partHref(String(r.code))} className="text-[color:var(--p-text)]">{String(r.name)}</Link>
                  <span className={`block text-xs ${muted}`}>{String(r.who ?? "")} · {when(String(r.at))}</span></span>
                <b className="font-mono" style={{ color: Number(r.qty) < 0 ? "#b91c1c" : Number(r.qty) > 0 ? "#15803d" : undefined }}>{signed(Number(r.qty))}</b>
              </li>
            ))}
          </ul>
        ) : <p className={`py-2 text-sm ${muted}`}>No changes yet.</p>)}
        {c.type === "pending_edits" && <PendingEdits data={data as { to_approve: number; mine: Record<string, unknown>[] } | undefined} />}
      </div>
    </section>
  );
}

function OpenOrder({ r }: { r: Req }) {
  const waiting = r.lines.filter((l) => left(l) > 0), due = nextDue(r);
  return (
    <li className="py-2">
      <Link href={`/portal/inventory/orders?order=${r.num}`} className="block no-underline">
        <div className="flex items-baseline justify-between gap-2">
          <b className="min-w-0 truncate text-[color:var(--p-text)]">{r.title}</b>
          <span className="shrink-0 font-mono text-[0.6rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">{statusText(r)}</span>
        </div>
        <div className="text-xs text-[color:var(--p-text-muted)]">
          {[r.vendor?.name, r.order?.po_no ? `PO ${r.order.po_no}` : `Request #${r.num}`, money(r.actual_total ?? r.approved_total ?? r.est_total),
            notChecked(r) ? "not being checked in" : `${waiting.length} of ${r.lines.length} item${r.lines.length === 1 ? "" : "s"} to come`, due && `expected ${shortDate(due)}`].filter(Boolean).join(" · ")}
        </div>
      </Link>
    </li>
  );
}

function PendingEdits({ data }: { data?: { to_approve: number; mine: Record<string, unknown>[] } }) {
  if (!data) return null;
  return (
    <div className="text-sm">
      {data.to_approve > 0 && (
        <Link href="/portal/inventory/requests" className="my-1 block rounded-lg bg-[color:var(--p-hint-bg)] p-2 font-semibold text-[color:var(--p-text)] no-underline">
          {data.to_approve} waiting for you →
        </Link>
      )}
      {data.mine.length ? (
        <ul className="divide-y divide-[color:var(--p-border)]">
          {data.mine.map((r) => (
            <li key={String(r.id)} className="flex justify-between gap-2 py-2">
              <span className="min-w-0 truncate">{String(r.name)}</span>
              <span className="font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">{String(r.status)}</span>
            </li>
          ))}
        </ul>
      ) : data.to_approve === 0 && <p className={`py-2 ${muted}`}>No edit requests.</p>}
    </div>
  );
}

function DashEditor({ cards, locations, onSaved }: { cards: Card[]; locations: { id: string; code: string; name: string; depth: number }[]; onSaved: () => void }) {
  const [list, setList] = useState<Card[]>(cards);
  const [add, setAdd] = useState<CardType>("recent");
  const [loc, setLoc] = useState(locations[0]?.id ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const move = (i: number, d: -1 | 1) => setList((l) => {
    const n = [...l]; const j = i + d;
    if (j < 0 || j >= n.length) return l;
    [n[i], n[j]] = [n[j]!, n[i]!];
    return n;
  });
  const save = async (reset = false) => {
    setBusy(true); setErr(null);
    const client = sb();
    const { data: u } = await client.auth.getUser();
    const me = u.user?.id;
    const { error } = reset
      ? await client.from("inv_dashboards").delete().eq("member_id", me!)
      : await client.from("inv_dashboards").upsert({ member_id: me, cards: list, updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) setErr(error.message); else onSaved();
  };
  const filters: Partial<Record<CardType, { v: string; label: string }[]>> = {
    low_stock: [{ v: "all", label: "All parts" }, { v: "subteam", label: "My subteams" }, { v: "favorites", label: "My favorites" }],
    recent_moves: [{ v: "all", label: "Team-wide" }, { v: "mine", label: "Mine only" }],
  };
  return (
    <div className={`${card} mt-6 p-4`}>
      <h2 className="font-display text-lg font-bold">Edit dashboard</h2>
      <p className={`text-sm ${muted}`}>Add, reorder and size your cards. Your layout follows you to every device.</p>
      <ol className="mt-3 grid gap-2">
        {list.map((c, i) => {
          const meta = CARD_TYPES.find((t) => t.type === c.type);
          const l = c.type === "location" ? locations.find((x) => x.id === c.location_id) : null;
          return (
            <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--p-border)] p-2">
              <span className="min-w-0 flex-1 font-semibold">{meta?.label}{l ? ` · ${l.code}` : ""}</span>
              {filters[c.type] && (
                <select value={c.filter ?? "all"} aria-label="Show" className={`${inputCls} w-auto`}
                  onChange={(e) => setList((x) => x.map((y, j) => (j === i ? { ...y, filter: e.target.value } : y)))}>
                  {filters[c.type]!.map((f) => <option key={f.v} value={f.v}>{f.label}</option>)}
                </select>
              )}
              <select value={c.size ?? "compact"} aria-label="Size" className={`${inputCls} w-auto`}
                onChange={(e) => setList((x) => x.map((y, j) => (j === i ? { ...y, size: e.target.value as Card["size"] } : y)))}>
                <option value="compact">Compact (5)</option><option value="tall">Tall (10)</option>
              </select>
              <button type="button" className={btnSmall} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className={btnSmall} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className={btnSmall} onClick={() => setList((x) => x.filter((_, j) => j !== i))} aria-label="Remove">×</button>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="grid gap-1"><span className={monoLabel}>Add a card</span>
          <select value={add} onChange={(e) => setAdd(e.target.value as CardType)} className={inputCls}>
            {CARD_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
          </select>
        </label>
        {add === "location" && (
          <label className="grid gap-1"><span className={monoLabel}>Location</span>
            <select value={loc} onChange={(e) => setLoc(e.target.value)} className={inputCls}>
              {locations.map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}</option>)}
            </select>
          </label>
        )}
        <button type="button" className={btnGhost} onClick={() => setList((x) => [...x, add === "location" ? { type: add, location_id: loc } : { type: add }])}>+ Add</button>
      </div>
      <ErrorLine>{err}</ErrorLine>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={btnCta} disabled={busy} onClick={() => save()}>Save layout</button>
        <button type="button" className={btnGhost} disabled={busy} onClick={() => save(true)}>Reset to default</button>
      </div>
    </div>
  );
}

/** Low-stock alerts by email / ntfy push (notification_prefs, same row as the other apps). */
function MyAlerts({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState<{ inv_email: boolean; inv_push: boolean } | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const client = sb();
    client.auth.getUser().then(async ({ data }) => {
      const id = data.user?.id ?? null;
      setMe(id);
      if (!id) return;
      const { data: p } = await client.from("notification_prefs").select("inv_email, inv_push").eq("user_id", id).maybeSingle();
      setPrefs({ inv_email: p?.inv_email !== false, inv_push: p?.inv_push !== false });
    });
  }, []);
  const set = async (k: "inv_email" | "inv_push", v: boolean) => {
    const was = prefs;
    setPrefs((p) => p && { ...p, [k]: v }); setErr(null);
    const { error } = await sb().from("notification_prefs").upsert({ user_id: me, [k]: v });
    if (error) { setPrefs(was); setErr(error.message); }
  };
  return (
    <Sheet title="My alerts" onClose={onClose}>
      <p className={`text-sm ${muted}`}>Low-stock alerts for parts you starred (and, for approvers, your subteam&apos;s parts). Phone pushes use the topic you set up in <Link href="/portal/settings#phone" className="underline">Settings</Link>.</p>
      {!prefs || !me ? <div className="mt-3"><Loading rows={1} /></div> : <>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.inv_email} onChange={(e) => set("inv_email", e.target.checked)} /> Email me</label>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={prefs.inv_push} onChange={(e) => set("inv_push", e.target.checked)} /> Push to my phone</label>
      </>}
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}
