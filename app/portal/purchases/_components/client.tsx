"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { uploadAppFile } from "@/lib/app-files-client";
import { fileType } from "@/lib/receipt-photo";
import { READ_KINDS, countedTotal, payingFiles, priceEach, sameStore, sumReceipts, type Receipt, type ReceiptFields } from "@/lib/receipts";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { indentLabel } from "@/lib/finance";
import { CYCLES, REMIND_OPTIONS, addMonths, cycleLabel, remindLabel, type SubPick } from "@/lib/subscriptions";
import { CONDITIONS, FILE_KINDS, buyPrice, lineTotal, money, priceChange, priceSummary, ref, shortDate, type Line, type LinkedPart, type PartHit, type PricePoint, type PurRequest, type Vendor } from "@/lib/purchases";
import {
  addFile, cancelRequest, decide, deleteDraft, lookupPrices, receiveLine, removeFile, saveArrival, saveRequest, submitDraft, type ActionState,
} from "../actions";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { LinkSheet } from "@/app/portal/inventory/_components/LinkSheet";
import { Confirm } from "@/app/portal/inventory/_components/ui";
import { partHref } from "@/lib/inventory";
import { DownloadButton, ReceiptDetails, ReceiptStart, ReceiptsTotal, saveReading, type ReceiptCheck } from "./Receipt";
import { Field, btnCta, btnGhost, btnSmall, errorBox, inputBase, inputCls, muted, faint, capsNew, card } from "@/app/portal/sponsors/_components/ui";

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

// ---------------------------------------------------------------- Inventory link

const partLabel = (p: LinkedPart) => `${p.name}${p.ipn || p.code ? ` (${p.ipn || p.code})` : ""}`;

/** Under a request line: the Inventory part it's linked to, or parts that look like the same thing. */
export function PartHint({ part, name, price, linked, onLink, onPrice }: {
  part: string; name: string; price: string; linked: LinkedPart | null; onLink: (p: LinkedPart | null) => void; onPrice: (price: string) => void;
}) {
  const key = `${part.trim().toUpperCase()}|${name.trim().toLowerCase()}`;
  const usable = !linked && (part.trim().length >= 2 || name.trim().length >= 3);
  const [found, setFound] = useState<{ key: string; hits: PartHit[] } | null>(null);
  useEffect(() => {
    if (!usable) return;
    let live = true;
    // Straight to Supabase, like the Inventory app, so typing costs Vercel nothing.
    const t = setTimeout(() => {
      const sb = createClient();
      (async () => {
        const hits = ((await sb.rpc("pur_part_suggest", { p_part: part.trim().slice(0, 80), p_name: name.trim().slice(0, 200) })).data ?? []) as PartHit[];
        // What linking fills the line in with. If this can't be read, linking still works.
        const more = hits.length && live ? (await sb.from("inv_parts").select("id, part_no, url, price, price_on").in("id", hits.map((h) => h.id))).data ?? [] : [];
        if (live) setFound({ key, hits: hits.map((h) => ({ ...h, ...more.find((m) => m.id === h.id) })) });
      })().catch(() => {});
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [key, usable, part, name]);

  if (linked) {
    const cost = buyPrice(linked), pack = linked.pack_qty && linked.pack_qty > 1 ? ` for a pack of ${linked.pack_qty}` : "";
    const same = cost != null && price.trim() !== "" && Math.abs(n(price) - cost) < 0.005;
    return (
      <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${muted}`}>
        <span>✓ Linked to {linked.code
          ? <a href={partHref(linked.code)} target="_blank" rel="noreferrer" className="font-semibold text-[color:var(--p-accent)] underline">{partLabel(linked)}</a>
          : linked.name}. Stock goes up when it&apos;s checked in{linked.pack_qty && linked.pack_qty > 1 ? `, ${linked.pack_qty} for each one bought` : ""}.</span>
        {cost != null && (
          <span>{same ? "Price from Inventory: " : "Inventory price: "}<span className="font-mono font-semibold">{money(cost)}</span>{pack}{linked.price_on ? `, ${shortDate(linked.price_on, true)}` : ""}.{" "}
            {same ? "Type over it if it changed." : <button type="button" className="underline" onClick={() => onPrice(cost.toFixed(2))}>Use it</button>}</span>
        )}
        <button type="button" className="underline" onClick={() => onLink(null)}>Unlink</button>
      </p>
    );
  }
  if (!usable || !found || found.key !== key || !found.hits.length) return null;
  const exact = found.hits[0].match === "exact";
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${muted}`}>
      <span>{exact ? "In Inventory:" : "Maybe in Inventory:"}</span>
      {found.hits.map((h) => (
        <span key={h.id} className="inline-flex flex-wrap items-center gap-1.5">
          <span><b>{partLabel(h)}</b>{h.size_line ? ` ${h.size_line}` : ""} · {Number(h.on_hand)} on hand{buyPrice(h) != null ? ` · ${money(buyPrice(h)!)}` : ""}</span>
          <button type="button" className={btnSmall} aria-label={`Link to ${h.name}`}
            onClick={() => onLink({ id: h.id, code: h.code, ipn: h.ipn, name: h.name, pack_qty: h.pack_qty == null ? null : Number(h.pack_qty), part_no: h.part_no, url: h.url, price: h.price, price_on: h.price_on })}>Link</button>
        </span>
      ))}
    </div>
  );
}

/** On a purchase or the Receiving page: the linked part, or a button to link one (also after it arrived). */
export function LinePart({ line, part, canLink, checkInOff }: {
  line: Line; part: LinkedPart | null; canLink: boolean; checkInOff?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  if (line.inventory_item_id) {
    return (
      <span className={`block text-xs ${muted}`}>
        Inventory: {part ? <a href={partHref(part.code)} className="text-[color:var(--p-accent)] underline">{partLabel(part)}</a> : "linked"}
      </span>
    );
  }
  if (!canLink) return null;
  return (
    <span className="mt-1 block">
      <button type="button" className={btnSmall} onClick={() => setOpen(true)}>Link to Inventory</button>
      {open && <LinkSheet line={line} checkInOff={checkInOff} onClose={() => setOpen(false)} onDone={() => { setOpen(false); router.refresh(); }} />}
    </span>
  );
}

// ---------------------------------------------------------------- request form

interface LineDraft { key: string; id?: string; name: string; part_no: string; url: string; qty: string; unit_price: string; part: LinkedPart | null;
  /** What linking filled in, and what was there before, so unlinking can put it back. */
  filled?: Partial<Record<Fillable, { was: string; now: string }>> }
type Fillable = "name" | "part_no" | "url" | "unit_price";
const blank = (): LineDraft => ({ key: crypto.randomUUID(), name: "", part_no: "", url: "", qty: "1", unit_price: "", part: null });
const n = (v: string) => { const x = parseFloat(v.replace(/[$,\s]/g, "")); return Number.isFinite(x) ? x : 0; };

const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
/**
 * Link a line to an Inventory part and fill in the rest of it, or unlink it. Only empty boxes are filled, except that
 * a part number that was only started, or our own Inventory number, becomes the manufacturer's.
 */
function linkLine(l: LineDraft, part: LinkedPart | null): LineDraft {
  const out: LineDraft = { ...l, part, filled: undefined };
  // Take back what the last link filled in, unless it was changed since.
  for (const [k, v] of Object.entries(l.filled ?? {}) as [Fillable, { was: string; now: string }][]) if (out[k] === v.now) out[k] = v.was;
  if (!part) return out;
  const typed = plain(out.part_no), full = part.part_no?.trim() ?? "";
  const swap = !typed || plain(full).startsWith(typed) || [part.ipn, part.code].some((c) => c && plain(c) === typed);
  const want: Record<Fillable, string> = {
    name: out.name.trim() ? "" : part.name,
    part_no: swap ? full : "",
    url: out.url.trim() ? "" : part.url ?? "",
    unit_price: out.unit_price.trim() ? "" : buyPrice(part)?.toFixed(2) ?? "",
  };
  const filled: LineDraft["filled"] = {};
  for (const [k, now] of Object.entries(want) as [Fillable, string][]) if (now && now !== out[k]) { filled[k] = { was: out[k], now }; out[k] = now; }
  return { ...out, filled };
}

/** Lets the items be dragged into another order by their handle, or moved with the arrow keys. */
function useLineOrder(lines: LineDraft[], setLines: (f: (ls: LineDraft[]) => LineDraft[]) => void) {
  const table = useRef<HTMLTableElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const move = (key: string, to: (from: number, count: number) => number) => setLines((ls) => {
    const from = ls.findIndex((l) => l.key === key), at = Math.max(0, Math.min(ls.length - 1, to(from, ls.length)));
    if (from < 0 || at === from) return ls;
    const rest = ls.filter((l) => l.key !== key);
    rest.splice(at, 0, ls[from]);
    return rest;
  });
  const handle = (key: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0 || stop.current) return;
      const id = e.pointerId;
      // On the window, because the handle itself moves in the page while it's dragged.
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== id || !table.current) return;
        const others = [...table.current.querySelectorAll<HTMLElement>("[data-line]")].filter((x) => x.dataset.line !== key);
        const above = others.filter((x) => { const b = x.getBoundingClientRect(); return b.top + b.height / 2 < ev.clientY; }).length;
        move(key, () => above);
      };
      const end = (ev: PointerEvent) => { if (ev.pointerId === id) stop.current?.(); };
      stop.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        stop.current = null;
        setDragging(null);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
      setDragging(key);
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (!step) return;
      e.preventDefault();
      const el = e.currentTarget;
      move(key, (from) => from + step);
      requestAnimationFrame(() => el.focus()); // moving it in the page can drop the focus
    },
  });
  return { table, dragging, handle };
}

export interface FormProps {
  request?: PurRequest;
  lines?: Line[];
  /** Inventory parts the lines are already linked to, by part id. */
  linkedParts?: Record<string, LinkedPart>;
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
  /** Can this person open Inventory? Without it nothing can be looked up there. */
  inventory: boolean;
  /** New request started from a subscription's "Request the renewal in Purchases". */
  prefill?: Partial<PurRequest>;
  prefillLines?: { name: string; unit_price: number }[];
}

const snapshot = (f: HTMLFormElement) => JSON.stringify([...new FormData(f)].map(([k, v]) => [k, typeof v === "string" ? v : v.name]));

/** Knows if anything in the form was changed, and asks before leaving it: Cancel, a link on the page, or closing the tab. */
function useLeaveCheck(done: boolean, hasFile: boolean) {
  const form = useRef<HTMLFormElement>(null);
  const start = useRef<string | null>(null);
  const [leaving, setLeaving] = useState<{ href: string | null } | null>(null); // href null = the Cancel button
  const changed = useCallback(() => !done && !!form.current && (hasFile || snapshot(form.current) !== start.current), [done, hasFile]);
  const stay = useCallback(() => setLeaving(null), []);
  useEffect(() => {
    if (form.current) start.current ??= snapshot(form.current); // ??= because Next keeps a page you leave and runs this again when you're back
    return () => setLeaving(null);
  }, []);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (changed()) e.preventDefault(); };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, location.href);
      if (to.origin !== location.origin || to.pathname === location.pathname || !changed()) return;
      e.preventDefault();
      e.stopPropagation(); // before the link itself hears about it
      setLeaving({ href: to.pathname + to.search + to.hash });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, [changed]);
  return { form, leaving, setLeaving, stay, changed };
}

export function RequestForm(p: FormProps) {
  // Next keeps a page you leave, so a request that was thrown away has to start over or it would still be there next time.
  const [round, setRound] = useState(0);
  return <RequestFields key={round} {...p} onDiscard={() => setRound((x) => x + 1)} />;
}

function RequestFields(p: FormProps & { onDiscard: () => void }) {
  const r = p.request;
  const init: Partial<PurRequest> | undefined = r ?? p.prefill;
  const router = useRouter();
  const [state, submit, pending] = useKeptActionState<ActionState, FormData>(saveRequest.bind(null, r?.id ?? null), {});
  const [lines, setLines] = useState<LineDraft[]>(() =>
    p.lines?.length
      ? p.lines.map((l) => ({ key: l.id, id: l.id, name: l.name, part_no: l.part_no ?? "", url: l.url ?? "", qty: String(l.qty), unit_price: String(l.unit_price),
          part: l.inventory_item_id ? p.linkedParts?.[l.inventory_item_id] ?? { id: l.inventory_item_id, code: "", ipn: null, name: "an Inventory part", pack_qty: null } : null }))
      : p.prefillLines?.length
        ? p.prefillLines.map((l) => ({ ...blank(), name: l.name, unit_price: String(l.unit_price) }))
        : [blank()]);
  const [vendorId, setVendorId] = useState(init?.vendor_id ?? "");
  const [category, setCategory] = useState(init?.category_id ?? "");
  const [fund, setFund] = useState(init?.fund_id ?? "");
  const [recurring, setRecurring] = useState<"none" | "subscription" | "renewal">(init?.recurring ?? "none");
  const [pays, setPays] = useState<"team" | "person" | "gift">(r?.gift ? "gift" : r?.pays ?? "team");
  const [checkIn, setCheckIn] = useState(r?.check_in || r?.status === "ordered" || r?.status === "received"); // already in Receiving: keep it there if the buyer paid
  const [ship, setShip] = useState(r ? String(r.est_shipping || "") : "");
  const [tax, setTax] = useState(r ? String(r.est_tax || "") : "");
  const [emergency, setEmergency] = useState(r?.emergency ?? false);
  const [title, setTitle] = useState(init?.title ?? "");
  const [vendorName, setVendorName] = useState("");
  const [paid, setPaid] = useState(r?.actual_total == null ? "" : String(r.actual_total));
  const [boughtOn, setBoughtOn] = useState(r?.purchased_on ?? "");
  const [receipt, setReceipt] = useState<File | null>(null);
  const receiptText = useRef<ReceiptFields | null>(null); // what was read from it
  const [invoice, setInvoice] = useState(init?.invoice_no ?? "");
  const { table, dragging, handle } = useLineOrder(lines, setLines);
  const vendor = p.vendors.find((v) => v.id === vendorId);
  // What an edit may touch (pur_edit in 0113 enforces it): approval settles the kind of purchase, an order its vendor, a payout who paid.
  const mine = !r || r.requested_by === p.meId;
  const early = !r || r.status === "draft" || r.status === "submitted";
  const settled = r?.status === "reimbursed" || r?.status === "gifted";
  const buyer = mine ? "I" : p.members.find((m) => m.id === r?.requested_by)?.label ?? "The requester";

  const subtotal = lines.reduce((s, l) => s + lineTotal({ qty: n(l.qty), unit_price: n(l.unit_price) }), 0);
  const total = Math.round((subtotal + n(ship) + n(tax)) * 100) / 100;
  const [firstTotal] = useState(total);

  // Budget for the chosen category: the nearest budget line at or above it.
  const budget = useMemo(() => {
    for (const id of p.categoryAncestors[category] ?? []) if (p.budgets[id]) return p.budgets[id];
    return null;
  }, [category, p.budgets, p.categoryAncestors]);
  const fundsForCat = p.funds.filter((f) => !f.allowed.length || (p.categoryAncestors[category] ?? []).some((a) => f.allowed.includes(a)));
  const gift = pays === "gift";
  // Gifted subscription: who pays the next time? The team taking it on is what needs an approval.
  const [giftNext, setGiftNext] = useState<"me" | "team" | "">(r?.gift && r.recurring !== "none" ? (r.gift_covers ? "me" : "team") : "");
  const freeGift = gift && (recurring === "none" || giftNext === "me");
  const leftGift = !!r?.gift && !gift;
  const fl = fund && !gift ? p.fundLeft[fund] : null;

  // Saved: attach the receipt this request was started from, then go to the purchase page.
  const saved = !!state.ok && !!state.id;
  const left = useRef(false);
  const typedInvoice = useRef(invoice); // the form has the last word on the number
  useEffect(() => { typedInvoice.current = invoice; }, [invoice]);
  useEffect(() => {
    if (!saved || left.current) return;
    left.current = true;
    const page = `/portal/purchases/${state.id}`;
    if (!receipt) { router.push(page); return; }
    addToPurchase({ requestId: state.id }, receipt, "receipt")
      .then(async (r) => { if (r.id && receiptText.current) await saveReading(r.id, { ...receiptText.current, invoice_no: typedInvoice.current.trim() || null }); return r.error; }, () => "failed")
      .then((error) => router.push(error ? `${page}?receipt=failed` : page));
  }, [saved, state.id, receipt, router]);

  /** Fill in from a receipt. Anything already typed stays. */
  const fromReceipt = (x: ReceiptFields) => {
    receiptText.current = x;
    const known = x.store ? p.vendors.find((v) => !v.archived_at && sameStore(x.store!, v.name)) : undefined;
    if (!vendorId && !vendorName) {
      if (known) {
        setVendorId(known.id);
        if (known.default_category_id && !category) setCategory(known.default_category_id);
      } else if (x.store) setVendorName(x.store);
    }
    if (x.items.length && lines.every((l) => !l.name.trim() && !l.part_no.trim() && !l.unit_price.trim())) {
      setLines(x.items.map((i) => ({ ...blank(), name: i.name, part_no: i.part_no ?? "", qty: String(i.qty), unit_price: priceEach(i)?.toFixed(2) ?? "" })));
      if (!title.trim()) setTitle((x.items.length === 1 ? x.items[0].name : `${known?.name ?? x.store ?? "Receipt"}: ${x.items[0].name} and ${x.items.length - 1} more`).slice(0, 160));
    }
    if (!ship.trim() && x.shipping) setShip(x.shipping.toFixed(2));
    if (!tax.trim() && x.tax) setTax(x.tax.toFixed(2));
    if (!paid.trim() && x.total != null) setPaid(x.total.toFixed(2));
    if (!invoice.trim() && x.invoice_no) setInvoice(x.invoice_no);
    if (!boughtOn && x.bought_on) setBoughtOn(x.bought_on);
    if (pays === "team") setPays("person");
  };

  const { form, leaving, setLeaving, stay, changed } = useLeaveCheck(saved, !!receipt);
  const leave = (href: string | null) => {
    if (href) router.push(href);
    else if (window.history.length > 1) router.back();
    else router.push(r ? `/portal/purchases/${r.id}` : "/portal/purchases");
  };
  const editing = !!r && r.status !== "draft";

  const set = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <form ref={form} onSubmit={submit} className="grid grid-cols-1 gap-6">
      {r && <input type="hidden" name="seen" value={r.updated_at} />}
      <input type="hidden" name="lines" value={JSON.stringify(lines.map(({ id, name, part_no, url, qty, unit_price, part }) => ({ id, name, part_no, url, qty, unit_price, inventory_item_id: part?.id ?? null })))} />

      {!r && !p.prefill && <ReceiptStart file={receipt} vendors={p.vendors.map((v) => v.name)} onRead={fromReceipt}
        onFile={(f) => { receiptText.current = null; setReceipt(f); }} />}

      <section className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
        <Field label="What is it?" wide>
          <input name="title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={recurring === "none" ? "e.g. Swerve module spares" : recurring === "renewal" ? "e.g. team9181.org domain renewal" : "e.g. Claude Team plan"} className={inputCls} />
        </Field>
        <Field label="Vendor" hint={r?.order_id ? "Already ordered, so the vendor stays." : vendor?.tax_exempt ? "Tax exempt on file: leave tax at $0." : vendor?.ship_days != null ? `Usually ships in ${vendor.ship_days} days.` : undefined}>
          <select name="vendor_id" value={vendorId} disabled={!!r?.order_id} onChange={(e) => {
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
              <input name="vendor_name" value={vendorName} onChange={(e) => setVendorName(e.target.value)} maxLength={120} placeholder="Name" className={inputCls} />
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
        <Field label="Paid from" hint={gift ? "Your gift, so no team money is used" : fl ? (fl.size != null ? `${money(Math.max(0, fl.size - fl.used))} left in this grant` : `${money(fl.used)} spent from it so far`) : "General team money"}>
          <select name="fund_id" value={gift ? "" : fund} onChange={(e) => setFund(e.target.value)} disabled={gift} className={inputCls}>
            <option value="">{gift ? "A gift to the team" : "General (unrestricted)"}</option>
            {fundsForCat.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
        {budget && !gift && total > 0 && budget.used + total > budget.budget && (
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
        <Field label="Invoice number (optional)">
          <input name="invoice_no" value={invoice} onChange={(e) => setInvoice(e.target.value)} maxLength={120} className={inputCls} />
        </Field>
        <Field label="Why do we need it?" wide>
          <textarea name="reason" rows={2} maxLength={2000} defaultValue={init?.reason ?? ""} className={inputCls} placeholder="One or two lines for the approver" />
        </Field>
      </section>

      {early && <RecurringSection kind={recurring} setKind={setRecurring} r={init} subs={p.subs} members={p.members} meId={p.meId}
        onRenewPick={(s) => {
          if (s.vendor_id && !vendorId) setVendorId(s.vendor_id);
          if (s.category_id && !category) setCategory(s.category_id);
        }} />}

      <section className={`${card} p-5`}>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">Items</h2>
        {recurring !== "none" && <p className={`mt-1 text-xs ${muted}`}>Enter the price for one billing cycle (for example one month, or one year of the domain).</p>}
        <p className={`mt-1 text-xs ${muted}`}>
          For the part number, use the manufacturer&apos;s own number.
          {p.inventory && " It’s also looked up in Inventory as you type: press Link on a match to tie this line to that part and fill in the rest, with its current price. You can change anything it fills in."}
        </p>
        {/* The padding leaves room for the highlight around a selected box, which scrolling areas cut off. */}
        <div className="-mx-1.5 mt-1.5 overflow-x-auto p-1.5">
          <table ref={table} className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className={`text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)] ${capsNew}`}>
                <th className="w-8"><span className="sr-only">Order</span></th><th className="py-1 pr-2">Item</th><th className="py-1 pr-2">Manufacturer&apos;s part #</th><th className="py-1 pr-2">Link</th>
                <th className="w-20 py-1 pr-2">Qty</th><th className="w-28 py-1 pr-2">Each</th><th className="w-24 py-1 text-right">Total</th><th className="w-8" />
              </tr>
            </thead>
              {lines.map((l) => (
                <tbody key={l.key} data-line={l.key} className={dragging === l.key ? "opacity-60 outline-2 outline-dashed outline-[color:var(--p-accent)]" : undefined}>
                <tr>
                  <td className="py-1 pr-1">
                    {lines.length > 1 && <button type="button" {...handle(l.key)} title="Drag to re-order" aria-label={`Move ${l.name || "item"}. Drag it, or use the up and down arrow keys.`}
                      className={`grid h-9 w-7 cursor-grab touch-none select-none place-items-center rounded ${faint} hover:text-[color:var(--p-text)] active:cursor-grabbing`}>⋮⋮</button>}
                  </td>
                  <td className="py-1 pr-2"><input value={l.name} onChange={(e) => set(l.key, { name: e.target.value })} maxLength={200} className={inputCls} aria-label="Item" placeholder="What" /></td>
                  <td className="py-1 pr-2"><input value={l.part_no} onChange={(e) => set(l.key, { part_no: e.target.value })} maxLength={80} className={inputCls} aria-label="Manufacturer's part number" placeholder="e.g. REV-21-1650" /></td>
                  <td className="py-1 pr-2"><input value={l.url} onChange={(e) => set(l.key, { url: e.target.value })} maxLength={1000} className={inputCls} aria-label="Link" placeholder="https://" /></td>
                  <td className="py-1 pr-2"><input value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} inputMode="decimal" className={inputCls} aria-label="Quantity" /></td>
                  <td className="py-1 pr-2"><input value={l.unit_price} onChange={(e) => set(l.key, { unit_price: e.target.value })} inputMode="decimal" className={inputCls} aria-label="Price each" placeholder="0.00" /></td>
                  <td className="py-1 text-right font-mono tabular-nums">{money(lineTotal({ qty: n(l.qty), unit_price: n(l.unit_price) }))}</td>
                  <td className="py-1 pl-2 text-right">
                    {lines.length > 1 && <button type="button" className={btnSmall} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} aria-label="Remove item">×</button>}
                  </td>
                </tr>
                <tr><td /><td colSpan={7} className="pb-1.5">
                  <PriceHint part={l.part_no} name={l.name} exclude={r?.id ?? null} price={n(l.unit_price)} vendorId={vendorId}
                    onPick={(price) => set(l.key, { unit_price: price.toFixed(2) })} />
                  <PartHint part={l.part_no} name={l.name} price={l.unit_price} linked={l.part} onPrice={(unit_price) => set(l.key, { unit_price })}
                    onLink={(part) => setLines((ls) => ls.map((x) => (x.key === l.key ? linkLine(x, part) : x)))} />
                </td></tr>
                </tbody>
              ))}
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
          <p className={`text-xs ${faint}`}>{gift ? (freeGift ? "A gift to the team: no approval needed." : "A gifted subscription: one approver if the team takes it on.") : total <= p.smallMax ? `Up to ${money(p.smallMax)}: one approver.` : "Bigger requests need a Lead (and over the large limit, two approvers)."}</p>
        </div>
      </section>

      <section className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
        {settled && <p className={`text-sm ${muted} sm:col-span-2`}>{r?.status === "gifted" ? "This gift is already confirmed" : "This is already paid back"}, so who paid can&apos;t change. Undo that on the purchase page first.</p>}
        <fieldset className="sm:col-span-2" disabled={settled}>
          <legend className={`font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>Who pays?</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm text-[color:var(--p-text)]">
            <label className="flex items-center gap-2"><input type="radio" name="pays" value="team" checked={pays === "team"} onChange={() => setPays("team")} /> The team buys it</label>
            <label className="flex items-center gap-2"><input type="radio" name="pays" value="person" checked={pays === "person"} onChange={() => setPays("person")} /> {mine ? "I paid (or will pay) and want to be paid back" : `${buyer} paid (or will pay) and wants to be paid back`}</label>
            <label className="flex items-center gap-2"><input type="radio" name="pays" value="gift" checked={gift} onChange={() => setPays("gift")} /> {mine ? "I paid (or will pay) and it’s my gift to the team" : `${buyer} paid (or will pay) and it’s a gift to the team`}</label>
          </div>
          {gift && mine && <p className={`mt-2 text-sm ${muted}`}>Thank you! You won&apos;t be paid back{freeGift ? ", and it doesn’t need approval" : ""}. Add your receipt so it can be confirmed.</p>}
          {gift && recurring !== "none" && (
            <div role="radiogroup" aria-labelledby="gift-next" className="mt-3 grid gap-2 text-sm text-[color:var(--p-text)]">
              <span id="gift-next" className="font-semibold">Who pays when it comes up again?</span>
              <label className="flex items-start gap-2"><input type="radio" name="gift_next" value="me" required checked={giftNext === "me"} onChange={() => setGiftNext("me")} className="mt-1" />
                <span>I will, or it just ends<span className={`block text-xs ${muted}`}>No approval, and it isn&apos;t added to the team&apos;s subscriptions.</span></span></label>
              <label className="flex items-start gap-2"><input type="radio" name="gift_next" value="team" required checked={giftNext === "team"} onChange={() => setGiftNext("team")} className="mt-1" />
                <span>The team takes it over<span className={`block text-xs ${muted}`}>One approver, then it&apos;s added to Subscriptions &amp; Renewals.</span></span></label>
              <span className={`text-xs ${faint}`}>Renewing one the team already has always takes one approver.</span>
            </div>
          )}
        </fieldset>
        {pays !== "team" && !settled && (
          <>
            <Field label="Receipt total" hint={receipt || r ? "If it's already bought." : "If you've already bought it. Upload the receipt on the next page."}>
              <input name="actual_total" value={paid} onChange={(e) => setPaid(e.target.value)} inputMode="decimal" className={inputCls} placeholder="0.00" />
            </Field>
            <Field label="Bought on"><input type="date" name="purchased_on" value={boughtOn} onChange={(e) => setBoughtOn(e.target.value)} className={inputCls} /></Field>
            <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
              <input type="checkbox" name="check_in" checked={checkIn} onChange={(e) => setCheckIn(e.target.checked)} className="mt-1" />
              <span>
                <b>Check these items in through Receiving</b>
                <span className={`block text-xs ${muted}`}>Optional. Tick it if they should add to Inventory stock. It doesn&apos;t hold up {gift ? "recording your gift" : "paying you back"}.</span>
                {!checkIn && lines.some((l) => l.part) && <span className={`block text-xs font-semibold ${muted}`}>You linked an item to Inventory. Its stock only goes up if this is ticked.</span>}
              </span>
            </label>
          </>
        )}
        {early && <label className="flex items-start gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
          <input type="checkbox" name="emergency" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} className="mt-1" />
          <span>
            <b>Emergency buy</b> (already bought at an event or in a pinch). Up to {money(p.emergencyLimit)} it&apos;s approved right away and reviewed afterwards.
            {emergency && total > p.emergencyLimit && <span className="block text-[color:var(--p-error-text)]">This is over the {money(p.emergencyLimit)} emergency limit, so it will need a normal approval.</span>}
          </span>
        </label>}
      </section>

      {state.error && <p className={errorBox} role="alert">{state.error}{state.message ? ` ${state.message}` : ""}</p>}
      {!p.canSubmit && <p className={errorBox}>Submitting is limited to selected students right now. You can save a draft and ask a Lead.</p>}
      <div className="flex flex-wrap gap-3">
        {p.canSubmit && (mine || r?.status !== "draft") && <button type="submit" name="intent" value="submit" className={btnCta} disabled={pending || saved}>{pending || saved ? "Saving…" : r && r.status !== "draft" ? "Save changes" : freeGift ? "Submit gift" : "Submit for approval"}</button>}
        {(!r || r.status === "draft") && <button type="submit" name="intent" value="save" className={btnGhost} disabled={pending || saved}>{mine ? "Save draft" : "Save changes"}</button>}
        <button type="button" className={btnGhost} disabled={pending}
          onClick={() => (changed() ? setLeaving({ href: null }) : leave(null))}>Cancel</button>
      </div>
      {leaving && (
        <Confirm title={editing ? "Leave without saving?" : "Cancel this request?"} confirmLabel={editing ? "Yes, drop my changes" : "Yes, cancel it"} cancelLabel="Keep editing"
          onCancel={stay} onConfirm={() => { p.onDiscard(); leave(leaving.href); }}>
          {editing ? "Your changes haven’t been saved, and you’ll lose them. The purchase stays as it was."
            : `What you’ve filled in hasn’t been saved, and you’ll lose it. To finish it later, keep editing and press ${mine ? "Save draft" : "Save changes"}.`}
        </Confirm>
      )}
      {r && r.status !== "draft" && !freeGift && (
        <p className={`text-sm ${total !== firstTotal || leftGift ? "font-semibold text-[color:var(--p-text)]" : muted}`} role="status">
          {leftGift ? "It was a gift, so it needs approval before the team pays for it."
            : total === firstTotal ? "The total is the same, so it doesn't need approval again."
              : `The total goes from ${money(firstTotal)} to ${money(total)}, so it ${r.status === "submitted" ? "starts its approval over" : "needs approval again"}.`}
        </p>
      )}
      {r && r.status !== "draft" && <p className={`text-xs ${faint}`}>The history shows who edited it and what changed.</p>}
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
    <section className={`${card} grid gap-4 p-5 sm:grid-cols-2`}>
      <fieldset className="sm:col-span-2">
        <legend className={`font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] ${capsNew}`}>What kind of purchase?</legend>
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

/** "Edit request" or "Edit order", after a divider when there's a button to its left. */
function EditLink({ id, label, divider }: { id: string; label: string; divider: boolean }) {
  return (
    <>
      {divider && <span aria-hidden="true" className="h-6 w-px shrink-0 bg-[color:var(--p-border-strong)]" />}
      <Link href={`/portal/purchases/${id}/edit`} className={`${btnSmall} shrink-0`}>{label}</Link>
    </>
  );
}

export function OwnerActions({ id, status, neverSubmitted, edit }: { id: string; status: string; neverSubmitted: boolean; edit: string | null }) {
  const [note, setNote] = useState("");
  const canDelete = status === "draft" && neverSubmitted;
  const canCancel = !canDelete && ["draft", "submitted", "approved"].includes(status);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" && <ActButton action={submitDraft.bind(null, id)} label="Submit for approval" className={btnCta} />}
      {canCancel && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (optional)" className={`${inputBase} w-full sm:w-44`} aria-label="Why cancel" />}
      <span className="inline-flex items-center gap-3">
        {canDelete && <ActButton action={deleteDraft.bind(null, id)} label="Delete draft" confirm="Yes, delete it" after="/portal/purchases" />}
        {canCancel && <ActButton action={() => cancelRequest(id, note)} label="Cancel request" confirm="Yes, cancel it" />}
        {edit && <EditLink id={id} label={edit} divider={canDelete || canCancel} />}
      </span>
    </div>
  );
}

export function CancelButton({ id, edit }: { id: string; edit: string | null }) {
  const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why" className={`${inputBase} w-full sm:w-44`} aria-label="Why cancel" />
      <span className="inline-flex items-center gap-3">
        <ActButton action={() => cancelRequest(id, note)} label="Cancel purchase" confirm="Yes, cancel it" />
        {edit && <EditLink id={id} label={edit} divider />}
      </span>
    </div>
  );
}

/** For a Lead who can edit someone else's purchase but no longer cancel it. */
export function EditButton({ id, label }: { id: string; label: string }) {
  return <EditLink id={id} label={label} divider={false} />;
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

/** When things should arrive: one date for everything, and a different one for any item that comes separately. */
export function ArrivalDates({ id, lines, whole, orderWide }: { id: string; lines: Pick<Line, "id" | "name" | "qty" | "qty_received" | "expected_on">[]; whole: string | null; orderWide: boolean }) {
  const open = lines.filter((l) => l.qty_received < l.qty);
  if (!open.length) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm text-[color:var(--p-accent)] underline">{whole || open.some((l) => l.expected_on) ? "Change arrival dates" : "Add arrival dates"}</summary>
      <ActionForm action={saveArrival.bind(null, id)} submitLabel="Save dates" className="mt-2 grid gap-3 text-sm">
        <Field label="Everything arrives" hint={orderWide ? "For the whole order, including other purchases on it." : undefined}>
          <input type="date" name="expected_on" defaultValue={whole ?? ""} className={`${inputCls} sm:max-w-48`} />
        </Field>
        <fieldset className="grid gap-2">
          <legend className={`mb-1 text-xs ${muted}`}>Only for items that come on a different day</legend>
          {open.map((l) => (
            <label key={l.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words">{l.name}</span>
              <input type="date" name={`line_${l.id}`} defaultValue={l.expected_on ?? ""} className={`${inputBase} py-0.5 text-xs`} aria-label={`${l.name} arrives`} />
            </label>
          ))}
        </fieldset>
      </ActionForm>
    </details>
  );
}

// ---------------------------------------------------------------- files

/** Uploads a file at full size and adds it to a purchase or order. */
async function addToPurchase(target: { requestId?: string; orderId?: string }, f: File, kind: string, onPct?: (n: number) => void): Promise<ActionState> {
  const safe = f.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
  const folder = target.requestId ? `requests/${target.requestId}` : `orders/${target.orderId}`;
  const path = `${folder}/${crypto.randomUUID()}-${safe}`;
  const { error } = await uploadAppFile("purchases", path, f, onPct);
  if (error) return { error };
  return addFile(target, path, f.name, kind);
}

export function FileBox({ target, canAdd, files, defaultKind = "receipt", check }: {
  target: { requestId?: string; orderId?: string };
  canAdd: boolean;
  files: { id: string; name: string; kind: string; bucket: string; path: string; url?: string; canRemove: boolean; receipt: Receipt | null }[];
  defaultKind?: string;
  check: ReceiptCheck;
}) {
  const [fresh, setFresh] = useState<{ id: string; file: File } | null>(null); // just added: read it from here, at full size
  const [kind, setKind] = useState(defaultKind);
  const [msg, setMsg] = useState<string | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const label = (k: string) => FILE_KINDS.find((x) => x.key === k)?.label ?? k;
  const paying = payingFiles(files);
  const sum = paying.length > 1 ? sumReceipts(paying.map((f) => f.receipt)) : null;
  return (
    <div className="grid gap-2 text-sm">
      {files.length ? (
        <ul className="grid gap-1">
          {files.map((f) => (
            <li key={f.id}>
              <div className="flex flex-wrap items-center gap-2">
              <span className={`font-mono text-[0.6rem] uppercase ${faint}`}>{label(f.kind)}</span>
              {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="text-[color:var(--p-accent)] underline">{f.name}</a> : <span>{f.name}</span>}
              {f.url && <DownloadButton bucket={f.bucket} path={f.path} name={f.name} url={f.url} />}
              {f.canRemove && <ActButton action={removeFile.bind(null, f.id)} label="Remove" confirm="Yes, remove" />}
              </div>
              {READ_KINDS.includes(f.kind) && <ReceiptDetails file={f} fresh={fresh?.id === f.id ? fresh.file : null} check={check} canRead={canAdd} sum={paying.includes(f) ? sum : null} />}
            </li>
          ))}
        </ul>
      ) : <p className={muted}>No files yet.</p>}
      {sum && <ReceiptsTotal sum={sum} check={check} single={paying.some((f) => f.receipt && check.total != null && countedTotal(f.receipt) === check.total)} />}
      {canAdd && (
        <div className="flex flex-wrap items-center gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${inputBase} py-1 text-xs`} aria-label="Kind of file">
            {FILE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <label className={`${btnSmall} cursor-pointer`}>
            {busy ? (pct == null ? "Uploading…" : `Uploading… ${pct}%`) : "Upload a file"}
            <input type="file" className="sr-only" disabled={busy}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setBusy(true); setPct(null);
                const r = await addToPurchase(target, f, kind, setPct).catch((): ActionState => ({ error: "Upload failed. Try again." }));
                setBusy(false);
                setMsg(r.error ?? null);
                if (r.error) return;
                if (r.id && /^image\/|\/pdf$/.test(fileType(f))) setFresh({ id: r.id, file: f });
                router.refresh();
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
        <input type="file" className="sr-only" disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            const safe = f.name.replace(/[^\w.\-]+/g, "_").slice(-80) || "certificate";
            const path = `vendors/${vendorId}/${crypto.randomUUID()}-${safe}`;
            const { error } = await uploadAppFile("purchases", path, f);
            if (error) { setBusy(false); setMsg(error); return; }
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
