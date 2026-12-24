"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  LOW, MOVE_LABEL, frac, locHref, money, parseLen, partHref, pieceSize, qty, shortDate, signed, stockUnit, treeOrder, when,
  type MoveReply, type PartRow, type PartView, type Piece,
} from "@/lib/inventory";
import { errMsg, rpc, sb, signedUrls } from "@/lib/inventory-client";
import { taskHref } from "@/lib/tasks";
import { rpc as taskRpc } from "@/lib/tasks-client";
import { InvPage, useInv } from "./shell";
import { CutSheet, AddPiecesSheet } from "./CutStock";
import PartCodes from "./PartCodes";
import {
  Empty, ErrorLine, LocChip, LowBadge, Loading, Sheet, StockNum, StockSheet, Toaster, bigBtn, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted, toast,
} from "./ui";
import { PhotoViewer } from "./PhotoViewer";

export default function PartPage() {
  const { code } = useParams<{ code: string }>();
  const { can, ready, catalog, refreshCounts } = useInv();
  const router = useRouter();
  const [v, setV] = useState<PartView | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "take" | "add" | "count" | "move" | "cut" | "pieces" | "allocate" | "archive" | "build" | "parts_list">(null);
  const [menu, setMenu] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [viewing, setViewing] = useState(false);

  const load = useCallback(() => {
    rpc<PartView | null>("inv_part_view", { p_code: decodeURIComponent(code) }).then(setV).catch((e) => setErr(errMsg(e)));
  }, [code]);
  useEffect(() => { if (ready) load(); }, [ready, load]);
  useEffect(() => {
    const p = v?.part.photos[0];
    if (p) signedUrls([p]).then((u) => setPhoto(u[p] ?? null)).catch(() => {});
  }, [v?.part.photos]);

  // A stock change returns the new numbers; update in place, then refresh the lists quietly.
  const applied = (r: MoveReply) => {
    setV((x) => x && { ...x, part: { ...x.part, on_hand: r.on_hand, allocated: r.allocated, available: r.available, low_level: r.low_level, uncut_left: r.uncut_left },
      stock: x.stock.map((s) => ({ ...s, qty: r.stock.find((n) => n.location_id === s.location_id)?.qty ?? 0 })) });
    load();
    refreshCounts();
  };

  if (v === undefined) return <InvPage eyebrow="Part" title="…">{err ? <ErrorLine>{err}</ErrorLine> : <Loading />}</InvPage>;
  if (v === null) return <InvPage eyebrow="Part" title="Not found"><Empty>No part with code {decodeURIComponent(code)}. <Link href="/portal/inventory" className="underline">Search</Link></Empty></InvPage>;

  const p = v.part;
  const pieces = p.track_pieces;
  const canEdit = can("edit_parts") && (!p.locked || can("manage_categories"));
  const canAsk = !canEdit && (can("request_edits") || can("edit_parts"));
  const star = async () => {
    const client = sb();
    const { data } = await client.auth.getUser();
    if (v.favorite) await client.from("inv_favorites").delete().eq("member_id", data.user!.id).eq("part_id", p.id);
    else await client.from("inv_favorites").insert({ member_id: data.user!.id, part_id: p.id });
    setV({ ...v, favorite: !v.favorite });
  };
  const stockTarget = { id: p.id, name: p.name, unit: p.unit, default_location_id: p.default_location_id, stock: v.stock, is_virtual: p.is_virtual };
  const specFields = catalog?.categories.find((c) => c.id === p.category_id)?.fields ?? [];

  return (
    <InvPage eyebrow={v.category_path || "Part"} title={p.name}
      sub={<span className="flex flex-wrap items-center gap-2">
        {v.size_line && <span>{v.size_line}</span>}
        {p.ipn && <span className="rounded bg-[color:var(--p-hint-bg)] px-1.5 font-mono text-xs font-bold">{p.ipn}</span>}
        <span className="font-mono text-xs">{p.code}</span>
        {p.locked && <span className="rounded bg-[color:var(--p-hint-bg)] px-1.5 font-mono text-[0.6rem] uppercase">Locked</span>}
        {p.archived_at && <span className="rounded bg-[color:var(--p-error-bg)] px-1.5 font-mono text-[0.6rem] uppercase text-[color:var(--p-error-text)]">Archived</span>}
        {(v.my_request || v.pending_requests > 0) && <span className="rounded bg-[#ca8a04]/20 px-1.5 font-mono text-[0.6rem] uppercase text-[#a15c07]">Edit pending</span>}
      </span>}
      actions={<>
        <button type="button" onClick={star} aria-pressed={v.favorite} className={`${btnGhost} text-lg leading-none`} aria-label={v.favorite ? "Unstar" : "Star"}>
          <span className="text-[#c9a24b]">{v.favorite ? "★" : "☆"}</span>
        </button>
        <div className="relative">
          <button type="button" className={btnGhost} onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="More actions">⋯</button>
          {menu && (
            <div className="portal-surface absolute left-0 sm:left-auto sm:right-0 z-30 mt-1 w-56 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1 shadow-lg" onClick={() => setMenu(false)}>
              {(canEdit || canAsk) && <MenuLink href={`/portal/inventory/new?edit=${p.code}`}>{canEdit ? "Edit details" : "Suggest an edit"}</MenuLink>}
              {can("add_parts") && <MenuLink href={`/portal/inventory/new?dup=${p.code}`}>Duplicate</MenuLink>}
              {can("move_stock") && !pieces && <MenuBtn onClick={() => setSheet("count")}>Set count</MenuBtn>}
              {can("move_stock") && !pieces && v.stock.length > 0 && <MenuBtn onClick={() => setSheet("move")}>Move to another location</MenuBtn>}
              {can("allocate") && p.is_component && <MenuBtn onClick={() => setSheet("allocate")}>Allocate to a build</MenuBtn>}
              {canEdit && p.is_assembly && <MenuBtn onClick={() => setSheet("parts_list")}>Edit parts list</MenuBtn>}
              {!p.is_virtual && <MenuLink href={`/portal/inventory/labels?p=${p.code}`}>Print label</MenuLink>}
              <MenuLink href={`/portal/inventory/history?part=${p.code}`}>Full history</MenuLink>
              {p.purchasable && <MenuLink href="/portal/purchases/new">{p.made_in_house ? "Make more (Purchases)" : "Reorder in Purchases"}</MenuLink>}
              {can("delete_parts") && <MenuBtn onClick={() => setSheet("archive")}>{p.archived_at ? "Restore" : "Delete (archive)"}</MenuBtn>}
            </div>
          )}
        </div>
      </>}>
      <Toaster onUndone={applied} />
      <ErrorLine>{err}</ErrorLine>
      <div className="grid gap-5 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Left: the two answers people came for, then the actions. */}
        <div className="grid content-start gap-4">
          <section className={`${card} p-4`}>
            <div className="flex gap-4">
              {photo && (
                <button type="button" onClick={() => setViewing(true)} aria-label={`Open photo${p.photos.length > 1 ? `s (${p.photos.length})` : ""}`}
                  className="relative size-24 shrink-0 cursor-zoom-in overflow-hidden rounded-lg border border-[color:var(--p-border)] bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo} alt="" className="size-full object-cover" />
                  {p.photos.length > 1 && <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 font-mono text-[0.65rem] text-white">+{p.photos.length - 1}</span>}
                </button>
              )}
              {viewing && <PhotoViewer paths={p.photos} onClose={() => setViewing(false)} />}
              <div className="min-w-0">
                <div className={monoLabel}>Available</div>
                <div className="flex items-center gap-2"><StockNum p={p} big /><LowBadge level={p.low_level} /></div>
                <div className={`text-sm ${muted}`}>
                  {qty(p.on_hand)} on hand · {qty(p.allocated)} allocated
                  {p.min_qty != null && <> · min {qty(p.min_qty)}{v.low_threshold != null && <> (flag at {qty(v.low_threshold)})</>}</>}
                </div>
                {pieces && <div className={`text-sm ${muted}`}>{pieceSummary(v.pieces, p.shape)}{p.keep_uncut && p.uncut_left === 0 ? " · no full piece left" : ""}</div>}
              </div>
            </div>
            {!p.is_virtual && (
              <div className="mt-3 border-t border-[color:var(--p-border)] pt-3">
                <div className={monoLabel}>Location</div>
                {v.stock.length > 1 || (v.stock.length === 1 && v.stock[0]!.location_id !== p.default_location_id) ? (
                  <ul className="mt-1 grid gap-1">
                    {v.stock.map((s) => (
                      <li key={s.location_id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2"><LocChip loc={s} /><span className={`truncate ${muted}`}>{s.path}</span></span>
                        <b className="font-mono">{qty(s.qty)}</b>
                      </li>
                    ))}
                  </ul>
                ) : v.default_location ? (
                  <div className="mt-1 flex items-center gap-2 text-sm"><LocChip loc={v.default_location} /><span className={muted}>{v.default_location.path}</span></div>
                ) : <p className={`text-sm ${muted}`}>No location set{canEdit ? " · Edit details to pick one" : ""}.</p>}
              </div>
            )}
            {can("move_stock") && !p.archived_at && (
              <div className="mt-4 flex gap-3">
                {pieces ? (
                  <>
                    <button type="button" className={`${btnGhost} ${bigBtn}`} onClick={() => setSheet("cut")} disabled={!v.pieces.length}>✂ Cut</button>
                    <button type="button" className={`${btnCta} ${bigBtn}`} onClick={() => setSheet("pieces")}>+ Add piece</button>
                  </>
                ) : (
                  <>
                    <button type="button" className={`${btnGhost} ${bigBtn}`} onClick={() => setSheet("take")} disabled={p.on_hand <= 0}>− Take</button>
                    <button type="button" className={`${btnCta} ${bigBtn}`} onClick={() => setSheet("add")}>+ Add</button>
                  </>
                )}
              </div>
            )}
            {p.is_assembly && can("move_stock") && v.assembly.length > 0 && (
              <button type="button" className={`${btnGhost} mt-3 w-full`} onClick={() => setSheet("build")}>Build one</button>
            )}
          </section>

          {pieces && <PiecesList v={v} onChanged={applied} />}

          {(v.allocations.length > 0 || (can("allocate") && p.is_component)) && (
            <section className={`${card} p-4`}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold">Allocated to builds</h2>
                {can("allocate") && p.is_component && <button type="button" className={btnSmall} onClick={() => setSheet("allocate")}>Allocate</button>}
              </div>
              {v.allocations.length ? (
                <ul className="mt-2 divide-y divide-[color:var(--p-border)]">
                  {v.allocations.map((a) => {
                    const left = a.qty - a.used_qty;
                    return (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span><Link href={`/portal/inventory/builds/${a.build_id}`} className="font-semibold text-[color:var(--p-text)]">{a.build}</Link>
                          <span className={`block text-xs ${muted}`}>{qty(left)} reserved{a.used_qty ? `, ${qty(a.used_qty)} used` : ""}{a.due_on ? ` · ${shortDate(a.due_on)}` : ""}</span></span>
                        {can("allocate") && (
                          <span className="flex gap-1">
                            {!pieces && can("move_stock") && <AllocBtn label="Use" fn="inv_use_allocation" args={{ p_id: a.id }} onDone={applied} />}
                            <AllocBtn label="Release" fn="inv_release_allocation" args={{ p_id: a.id }} onDone={applied} />
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : <p className={`mt-1 text-sm ${muted}`}>Nothing reserved.</p>}
              {p.allocated > p.on_hand && <p className="mt-2 text-sm font-semibold text-[color:var(--p-error-text)]">Short {qty(p.allocated - p.on_hand)} for open builds.</p>}
            </section>
          )}

          {p.is_assembly && (
            <section className={`${card} p-4`}>
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold">Parts list</h2>
                {canEdit && <button type="button" className={btnSmall} onClick={() => setSheet("parts_list")}>Edit</button>}
              </div>
              {v.assembly.length ? (
                <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
                  {v.assembly.map((a) => (
                    <li key={a.part_id} className="flex justify-between gap-2 py-1.5">
                      <Link href={partHref(a.code)} className="truncate text-[color:var(--p-text)]">{a.name}</Link>
                      <span className="whitespace-nowrap font-mono">{qty(a.qty)} <span className={a.available < a.qty ? "text-[color:var(--p-error-text)]" : muted}>({qty(a.available)} avail.)</span></span>
                    </li>
                  ))}
                </ul>
              ) : <p className={`mt-1 text-sm ${muted}`}>No parts list yet.</p>}
            </section>
          )}

          <PartTasks id={p.id} />

          {v.incoming.length > 0 && (
            <section className={`${card} p-4`}>
              <h2 className="font-display text-lg font-bold">On order</h2>
              <ul className="mt-1 text-sm">
                {v.incoming.map((i) => (
                  <li key={i.request_id} className="flex justify-between py-1">
                    <Link href={`/portal/purchases/${i.request_id}`} className="text-[color:var(--p-accent)] underline">Request #{i.num}</Link>
                    <span>{qty(i.qty - i.received)} · {i.expected_on ? `expected ${shortDate(i.expected_on)}` : i.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right: details and history. */}
        <div className="grid content-start gap-4">
          <section className={`${card} p-4`}>
            <h2 className="font-display text-lg font-bold">Details</h2>
            {p.description && <p className="mt-1 whitespace-pre-line text-sm">{p.description}</p>}
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
              {specFields.map((f) => {
                const val = p.specs[f.key] ?? p.size[f.key];
                return val != null && val !== "" ? <Row key={f.key} k={f.label}>{f.type === "bool" ? (String(val) === "true" ? "Yes" : "No") : `${f.type === "number" && /^in/i.test(f.unit ?? "") ? frac(val) : val}${f.unit ? ` ${f.unit}` : ""}`}</Row> : null;
              })}
              {v.vendor && <Row k="Vendor">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="underline">{v.vendor.name} ↗</a> : v.vendor.name}{v.vendor2 ? `, ${v.vendor2.name}` : ""}</Row>}
              {!v.vendor && p.url && <Row k="Supplier link"><a href={p.url} target="_blank" rel="noreferrer" className="break-all underline">{p.url}</a></Row>}
              {p.part_no && <Row k="Part number"><span className="font-mono">{p.part_no}</span></Row>}
              {p.price != null && <Row k="Price">{money(p.price)}{p.price_on ? <span className={muted}> · {shortDate(p.price_on)}</span> : ""}</Row>}
              <Row k="Unit">{p.unit}{p.pack_qty ? ` · pack of ${p.pack_qty}` : ""}</Row>
              {p.subteam && <Row k="Subteam">{p.subteam}</Row>}
              {p.links.map((l, i) => <Row key={i} k={l.label || "Link"}><a href={l.url} target="_blank" rel="noreferrer" className="break-all underline">{l.url}</a></Row>)}
              <Row k="Flags">{flags(p).join(" · ") || "–"}</Row>
              {p.tags.length > 0 && <Row k="Tags"><span className="flex flex-wrap gap-1">{p.tags.map((t) => <span key={t} className="rounded-full bg-[color:var(--p-hint-bg)] px-2 text-xs">{t}</span>)}</span></Row>}
              {v.used_in.length > 0 && <Row k="Used in">{v.used_in.map((x, i) => <span key={x.code}>{i ? ", " : ""}<Link href={partHref(x.code)} className="underline">{x.name}</Link> × {qty(x.qty)}</span>)}</Row>}
            </dl>
            {p.notes && <p className="mt-3 whitespace-pre-line rounded bg-[color:var(--p-hint-bg)] p-2 text-sm">{p.notes}</p>}
            {v.my_request && (
              <p className="mt-3 rounded border border-[#ca8a04]/50 bg-[#ca8a04]/10 p-2 text-sm">
                Your edit is waiting for approval ({Object.keys(v.my_request.changes).length} field{Object.keys(v.my_request.changes).length === 1 ? "" : "s"}).{" "}
                <WithdrawBtn id={v.my_request.id} onDone={load} />
              </p>
            )}
          </section>

          <PartCodes v={v} canEdit={canEdit && !p.archived_at} onCodes={(codes) => setV((x) => x && { ...x, codes })} />

          <section className={`${card} p-4`}>
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-lg font-bold">History</h2>
              <Link href={`/portal/inventory/history?part=${p.code}`} className="text-xs text-[color:var(--p-accent)] underline">See all</Link>
            </div>
            <ul className="mt-1 divide-y divide-[color:var(--p-border)] text-sm">
              {mergeHistory(v).map((h) => (
                <li key={h.key} className={`flex items-baseline justify-between gap-2 py-2 ${h.grey ? "text-[color:var(--p-text-faint)]" : ""}`}>
                  <span className="min-w-0">
                    <span className="block truncate">{h.title}</span>
                    <span className="block text-xs text-[color:var(--p-text-muted)]">{h.sub}</span>
                  </span>
                  {h.qty != null && <b className={`whitespace-nowrap font-mono ${h.undone ? "line-through opacity-50" : ""}`} style={{ color: h.qty < 0 ? "#b91c1c" : h.qty > 0 ? "#15803d" : undefined }}>{signed(h.qty)}{h.after != null ? <span className={`font-normal ${muted}`}> → {qty(h.after)}</span> : null}</b>}
                </li>
              ))}
              {!v.history.length && !v.log.length && <li className={`py-2 ${muted}`}>No history yet.</li>}
            </ul>
          </section>
        </div>
      </div>

      {(sheet === "take" || sheet === "add" || sheet === "count") && <StockSheet part={stockTarget} mode={sheet} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "move" && <MoveSheet v={v} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "cut" && <CutSheet v={v} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "pieces" && <AddPiecesSheet v={v} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "allocate" && <AllocateSheet v={v} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "build" && <BuildSheet v={v} onClose={() => setSheet(null)} onDone={applied} />}
      {sheet === "parts_list" && <PartsListSheet v={v} onClose={() => setSheet(null)} onDone={load} />}
      {sheet === "archive" && <ArchiveSheet v={v} onClose={() => setSheet(null)} onDone={(gone) => (gone ? router.push("/portal/inventory") : load())} />}
    </InvPage>
  );
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <><dt className="font-mono text-[0.62rem] uppercase leading-5 tracking-[0.12em] text-[color:var(--p-accent)]">{k}</dt><dd className="min-w-0">{children}</dd></>
);
const MenuLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="block px-4 py-2.5 text-sm text-[color:var(--p-text)] no-underline hover:bg-[color:var(--p-hint-bg)]">{children}</Link>
);
const MenuBtn = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button type="button" onClick={onClick} className="block w-full px-4 py-2.5 text-left text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]">{children}</button>
);

function flags(p: PartView["part"]) {
  return [p.is_component && "Component", p.is_assembly && "Assembly", p.is_virtual && "Virtual", p.purchasable && "Purchasable",
    p.made_in_house && "Made by team", p.consumable && "Consumable", p.track_pieces && "Tracked as pieces", p.keep_uncut && "Keep 1 uncut"].filter(Boolean) as string[];
}

function pieceSummary(ps: Piece[], shape: string) {
  if (!ps.length) return "No pieces in stock";
  const full = ps.filter((x) => x.full_size).length;
  const biggest = ps[0]!;
  return `${full} full, ${ps.length - full} partial · largest ${pieceSize(biggest)}${shape === "sheet" ? "" : ""}`;
}

function mergeHistory(v: PartView) {
  const a = v.history.map((m) => ({
    key: `m${m.id}`, at: m.at, qty: m.qty === 0 ? null : Number(m.qty), after: m.after_qty, undone: m.undone, grey: false,
    title: [MOVE_LABEL[m.kind] ?? m.kind, m.reason, m.build].filter(Boolean).join(" · "),
    sub: [m.who, when(m.at), m.loc_code, m.note].filter(Boolean).join(" · "),
  }));
  const b = v.log.map((g) => ({
    key: `g${g.id}`, at: g.at, qty: null as number | null, after: null, undone: false, grey: true,
    title: `${g.action}${g.changes && g.action !== "Archived" ? `: ${Object.keys(g.changes).join(", ")}` : ""}`,
    sub: [g.who, when(g.at)].filter(Boolean).join(" · "),
  }));
  return [...a, ...b].sort((x, y) => y.at.localeCompare(x.at)).slice(0, 12);
}

function AllocBtn({ label, fn, args, onDone }: { label: string; fn: string; args: Record<string, unknown>; onDone: (r: MoveReply) => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={btnSmall} disabled={busy} onClick={async () => {
      setBusy(true);
      try { const r = await rpc<MoveReply>(fn, args); onDone(r); toast({ text: `${label} done.`, undo: label === "Use" ? r.move_id ?? undefined : undefined }); }
      catch (e) { toast({ text: errMsg(e), bad: true }); } finally { setBusy(false); }
    }}>{label}</button>
  );
}

function WithdrawBtn({ id, onDone }: { id: string; onDone: () => void }) {
  return <button type="button" className="font-semibold underline" onClick={async () => {
    try { await rpc("inv_decide_edit", { p_req: id, p_decision: "withdraw" }); onDone(); } catch (e) { toast({ text: errMsg(e), bad: true }); }
  }}>Withdraw</button>;
}

function PiecesList({ v, onChanged }: { v: PartView; onChanged: (r: MoveReply) => void }) {
  const { can, catalog } = useInv();
  const [find, setFind] = useState("");
  const [moving, setMoving] = useState<Piece | null>(null);
  const sheet = v.part.shape === "sheet";
  const parts = find.toLowerCase().split(/[x×*]/).map((s) => parseLen(s));
  const want = sheet ? (parts.length === 2 && parts[0] && parts[1] ? [parts[0], parts[1]] : null) : (parts[0] ? [parts[0]] : null);
  const fits = (pc: Piece) => !want ? true : sheet
    ? (pc.width! >= want[0]! && pc.len >= want[1]!) || (pc.width! >= want[1]! && pc.len >= want[0]!)
    : pc.len >= want[0]!;
  const shown = [...v.pieces].filter(fits).sort((a, b) => (want ? a.len * (a.width ?? 1) - b.len * (b.width ?? 1) : 0));
  const act = async (pc: Piece, status: "scrap" | "move", loc?: string) => {
    try { onChanged(await rpc<MoveReply>("inv_piece_update", { p_piece: pc.id, p_status: status, p_location: loc ?? null })); setMoving(null); }
    catch (e) { toast({ text: errMsg(e), bad: true }); }
  };
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-display text-lg font-bold">Pieces</h2>
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={sheet ? "Find piece: 22 x 34" : "Find piece: 30"} aria-label="Find a piece that fits"
        inputMode="decimal" className={`${inputCls} mt-2`} />
      <ul className="mt-2 divide-y divide-[color:var(--p-border)] text-sm">
        {shown.map((pc) => (
          <li key={pc.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="flex items-center gap-2">
              <b className="font-mono">{pc.code}</b><span>{pieceSize(pc)}</span>
              {pc.full_size && <span className="rounded bg-[color:var(--p-hint-bg)] px-1.5 font-mono text-[0.6rem] uppercase">Full</span>}
              {pc.loc_code && <LocChip loc={{ code: pc.loc_code, name: pc.loc_code, color: pc.loc_color }} />}
            </span>
            {can("move_stock") && (
              <span className="flex gap-1">
                <button type="button" className={btnSmall} onClick={() => setMoving(pc)}>Move</button>
                <button type="button" className={btnSmall} onClick={() => act(pc, "scrap")}>Scrap</button>
              </span>
            )}
          </li>
        ))}
        {!shown.length && <li className={`py-2 ${muted}`}>{want ? "No piece fits that size." : "No pieces in stock."}</li>}
      </ul>
      {moving && (
        <Sheet title={`Move ${moving.code}`} onClose={() => setMoving(null)}>
          <div className="grid gap-1">
            {treeOrder(catalog?.locations ?? []).map((l) => (
              <button key={l.id} type="button" className="rounded px-2 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)]" onClick={() => act(moving, "move", l.id)}>
                {"  ".repeat(l.depth)}<b className="font-mono">{l.code}</b> · {l.name}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </section>
  );
}

function MoveSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: (r: MoveReply) => void }) {
  const { catalog } = useInv();
  const [from, setFrom] = useState(v.stock[0]?.location_id ?? "");
  const [to, setTo] = useState("");
  const [n, setN] = useState(String(v.stock[0]?.qty ?? 1));
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try { onDone(await rpc<MoveReply>("inv_transfer", { p_part: v.part.id, p_from: from, p_to: to, p_qty: Number(n) })); onClose(); }
    catch (e) { setErr(errMsg(e)); }
  };
  return (
    <Sheet title="Move stock" onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="grid gap-1"><span className={monoLabel}>From</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls}>
            {v.stock.map((s) => <option key={s.location_id} value={s.location_id}>{s.code} · {s.name} ({qty(s.qty)})</option>)}
          </select></label>
        <label className="grid gap-1"><span className={monoLabel}>How many</span>
          <input type="number" min={0} step="any" inputMode="decimal" value={n} onChange={(e) => setN(e.target.value)} className={inputCls} /></label>
        <label className="grid gap-1"><span className={monoLabel}>To</span>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} required>
            <option value="">Pick a location</option>
            {treeOrder(catalog?.locations ?? []).filter((l) => l.id !== from).map((l) => <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}</option>)}
          </select></label>
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`}>Move</button>
      </form>
    </Sheet>
  );
}

function AllocateSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: (r: MoveReply) => void }) {
  const { catalog } = useInv();
  const [builds, setBuilds] = useState<{ id: string; name: string; status: string }[]>([]);
  const [build, setBuild] = useState("");
  const [newName, setNewName] = useState("");
  const [n, setN] = useState("1");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    rpc<{ id: string; name: string; status: string }[]>("inv_builds_view").then((b) => {
      const open = b.filter((x) => x.status === "open");
      setBuilds(open);
      setBuild(open[0]?.id ?? "new");
    }).catch(() => setBuild("new"));
  }, []);
  const save = async () => {
    try {
      let bid = build;
      if (build === "new") bid = await rpc<string>("inv_save_build", { p_id: null, p_name: newName, p_subteam: v.part.subteam, p_due: null });
      onDone(await rpc<MoveReply>("inv_allocate", { p_build: bid, p_part: v.part.id, p_qty: Number(n) }));
      toast({ text: `Reserved ${n} for the build.` });
      onClose();
    } catch (e) { setErr(errMsg(e)); }
  };
  void catalog;
  return (
    <Sheet title={`Allocate · ${v.part.name}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="grid gap-1"><span className={monoLabel}>Build</span>
          <select value={build} onChange={(e) => setBuild(e.target.value)} className={inputCls}>
            {builds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="new">+ New build…</option>
          </select></label>
        {build === "new" && <input value={newName} onChange={(e) => setNewName(e.target.value)} required placeholder="Build name, e.g. Comp bot drivetrain" className={inputCls} />}
        <label className="grid gap-1"><span className={monoLabel}>How many{v.part.track_pieces ? ` (${stockUnit(v.part)})` : ""}</span>
          <input type="number" min={0} step="any" inputMode="decimal" value={n} onChange={(e) => setN(e.target.value)} className={inputCls} /></label>
        <p className={`text-sm ${muted}`}>{qty(v.part.available)} available now.</p>
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`}>Reserve {n}</button>
      </form>
    </Sheet>
  );
}

function BuildSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: (r: MoveReply) => void }) {
  const [n, setN] = useState("1");
  const [err, setErr] = useState<string | null>(null);
  const short = v.assembly.filter((a) => a.available < a.qty * Number(n || 1));
  return (
    <Sheet title={`Build ${v.part.name}`} onClose={onClose}>
      <div className="grid gap-3">
        <label className="grid gap-1"><span className={monoLabel}>How many</span>
          <input type="number" min={1} max={50} value={n} onChange={(e) => setN(e.target.value)} className={inputCls} /></label>
        <ul className="text-sm">
          {v.assembly.map((a) => (
            <li key={a.part_id} className="flex justify-between"><span>{a.name}</span>
              <span className={a.available < a.qty * Number(n || 1) ? "font-semibold text-[color:var(--p-error-text)]" : muted}>−{qty(a.qty * Number(n || 1))} of {qty(a.available)}</span></li>
          ))}
        </ul>
        <ErrorLine>{err ?? (short.length ? `Not enough ${short.map((s) => s.name).join(", ")}.` : null)}</ErrorLine>
        <button type="button" className={`${btnCta} ${bigBtn}`} disabled={short.length > 0} onClick={async () => {
          try { onDone(await rpc<MoveReply>("inv_build_assembly", { p_part: v.part.id, p_qty: Number(n) })); toast({ text: `Built ${n}.` }); onClose(); }
          catch (e) { setErr(errMsg(e)); }
        }}>Build {n}</button>
      </div>
    </Sheet>
  );
}

function PartsListSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: () => void }) {
  const [items, setItems] = useState(v.assembly.map((a) => ({ part_id: a.part_id, name: a.name, qty: String(a.qty) })));
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<PartRow[]>("inv_search", { q, lim: 8 }).then(setHits).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Sheet title="Parts list" onClose={onClose}>
      <div className="grid gap-2">
        {items.map((it, i) => (
          <div key={it.part_id} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{it.name}</span>
            <input type="number" min={0} step="any" value={it.qty} aria-label={`Quantity of ${it.name}`} className={`${inputCls} w-20`}
              onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
            <button type="button" className={btnSmall} onClick={() => setItems((x) => x.filter((_, j) => j !== i))} aria-label="Remove">×</button>
          </div>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a part: search" className={inputCls} />
        {(q.trim().length < 2 ? [] : hits).filter((h) => h.id !== v.part.id && !items.some((i) => i.part_id === h.id)).map((h) => (
          <button key={h.id} type="button" className="rounded px-2 py-1.5 text-left text-sm hover:bg-[color:var(--p-hint-bg)]"
            onClick={() => { setItems((x) => [...x, { part_id: h.id, name: h.name, qty: "1" }]); setQ(""); }}>+ {h.name} <span className={muted}>{h.size_line}</span></button>
        ))}
        <ErrorLine>{err}</ErrorLine>
        <button type="button" className={btnCta} onClick={async () => {
          try { await rpc("inv_set_assembly_items", { p_part: v.part.id, p_items: items.map((i) => ({ part_id: i.part_id, qty: Number(i.qty) })) }); onDone(); onClose(); }
          catch (e) { setErr(errMsg(e)); }
        }}>Save parts list</button>
      </div>
    </Sheet>
  );
}

function ArchiveSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: (gone: boolean) => void }) {
  const { can } = useInv();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const p = v.part;
  const restore = !!p.archived_at;
  const risky = p.on_hand > 0 || v.allocations.length > 0;
  return (
    <Sheet title={restore ? `Restore ${p.name}` : `Delete ${p.name}`} onClose={onClose}>
      <div className="grid gap-3 text-sm">
        {restore ? <p>Archived{p.archive_reason ? `: ${p.archive_reason}` : ""}. Restoring puts it back in search and tables.</p> : (
          <>
            <p>The part is archived: it leaves search and tables, and its history is kept. A Lead can restore it.</p>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. duplicate of P-7K3D" className={inputCls} />
            {risky && (
              <label className="flex items-start gap-2 rounded border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] p-2 text-[color:var(--p-error-text)]">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5" />
                It still has {qty(p.on_hand)} on hand{v.allocations.length ? ` and ${v.allocations.length} open allocation(s)` : ""}. Archive anyway.
              </label>
            )}
          </>
        )}
        <ErrorLine>{err}</ErrorLine>
        <button type="button" className={btnCta} disabled={!restore && (!reason.trim() || (risky && !sure))} onClick={async () => {
          try { await rpc("inv_archive_part", { p_part: p.id, p_reason: reason, p_restore: restore }); onDone(false); onClose(); }
          catch (e) { setErr(errMsg(e)); }
        }}>{restore ? "Restore" : "Archive part"}</button>
        {can("manage_categories") && !v.history.length && (
          <button type="button" className={btnSmall} onClick={async () => {
            try { await rpc("inv_delete_part", { p_part: p.id }); onDone(true); } catch (e) { setErr(errMsg(e)); }
          }}>Delete for good (no history)</button>
        )}
      </div>
    </Sheet>
  );
}

export { LOW, frac, locHref };

/** Open tasks that need this part. Hidden for people who can't use Tasks, and when there are none. */
function PartTasks({ id }: { id: string }) {
  const [list, setList] = useState<{ n: number; title: string; qty: number; board: string; color: string; status: string; due: string | null }[]>([]);
  useEffect(() => { let on = true; taskRpc<typeof list>("tsk_for_part", { p_part: id }).then((r) => on && setList(r ?? [])).catch(() => {}); return () => { on = false; }; }, [id]);
  if (!list.length) return null;
  return (
    <section className={`${card} p-4`}>
      <h2 className="font-display text-lg font-bold">Tasks that need it</h2>
      <ul className="mt-1 divide-y divide-[color:var(--p-border)] text-sm">
        {list.map((t) => (
          <li key={t.n} className="flex items-baseline justify-between gap-3 py-1.5">
            <span className="min-w-0 break-words"><Link href={taskHref(t.n)} className="text-[color:var(--p-accent)] underline">{t.title}</Link><span className={`block text-xs ${muted}`}>{t.board} · {t.status}{t.due ? ` · due ${shortDate(t.due)}` : ""}</span></span>
            <span className="whitespace-nowrap font-mono">× {qty(Number(t.qty))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
