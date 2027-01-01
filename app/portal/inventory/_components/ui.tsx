"use client";
// Small display pieces shared by the Inventory pages (portal theme tokens).
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LOW, locHex, partHref, qty, stockUnit, treeOrder, type LocRef, type LowLevel, type MoveReply, type PartRow } from "@/lib/inventory";
import { errMsg, rpc, signedUrls, thumbPath } from "@/lib/inventory-client";
import { useInv } from "./shell";

export { Field, Empty, btnCta, btnGhost, btnSmall, inputCls, inputBase, panel, sectionTitle, faint, linkCls } from "@/app/portal/sponsors/_components/ui";
export { muted, errorBox, hintBox, chip, labelCls } from "@/app/portal/calendar/styles";
import { btnCta, btnGhost, btnSmall, inputCls } from "@/app/portal/sponsors/_components/ui";

export const card = "portal-surface rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]";
export const monoLabel = "font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";
export const th = "px-3 py-2 text-left font-mono text-[0.6rem] font-normal uppercase tracking-[0.14em] text-[color:var(--p-text-muted)]";
export const bigBtn = "flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg px-4 text-base font-bold disabled:opacity-50";

/** Color-coded location chip (never color alone: the code is always shown). */
export function LocChip({ loc, link = true, extra }: { loc: Pick<LocRef, "code" | "name" | "color"> | null | undefined; link?: boolean; extra?: number }) {
  if (!loc) return <span className="font-mono text-xs text-[color:var(--p-text-faint)]">No location</span>;
  const hex = locHex(loc.color);
  const body = (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border bg-[color:var(--p-surface)] px-2 py-0.5 font-mono text-xs font-bold text-[color:var(--p-text)]"
      style={{ borderColor: hex }} title={loc.name}>
      <span className="size-2 rounded-sm" style={{ background: hex }} aria-hidden />
      {loc.code}
      {extra ? <span className="font-normal text-[color:var(--p-text-faint)]">+{extra}</span> : null}
    </span>
  );
  return link ? <Link href={`/portal/inventory/l/${encodeURIComponent(loc.code)}`} className="portal-surface no-underline">{body}</Link> : <span className="portal-surface">{body}</span>;
}

export function LowBadge({ level }: { level: LowLevel }) {
  if (level === "ok") return null;
  const x = LOW[level];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[0.6rem] font-bold uppercase tracking-[0.08em]"
      style={{ color: x.color, background: `${x.color}1f`, textDecoration: level === "out" ? "line-through" : undefined }}>
      <span className="size-1.5 rounded-full" style={{ background: x.color }} aria-hidden />{x.label}
    </span>
  );
}

export function StockNum({ p, big }: { p: Pick<PartRow, "available" | "on_hand" | "allocated" | "low_level" | "track_pieces" | "shape" | "unit">; big?: boolean }) {
  const color = p.low_level === "ok" ? "var(--p-text)" : LOW[p.low_level].color;
  const u = stockUnit(p);
  return (
    <span className={`font-mono tabular-nums ${big ? "text-4xl font-bold" : "text-sm font-semibold"}`} style={{ color }}>
      {qty(p.available)}{u && <span className={`${big ? "text-base" : "text-xs"} font-normal text-[color:var(--p-text-muted)]`}> {u}</span>}
    </span>
  );
}

/** Thumbnail from the private bucket (signed URL), or a placeholder. */
export function Thumb({ path, size = 40 }: { path: string | null | undefined; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    signedUrls([thumbPath(path)]).then((u) => live && setUrl(u[thumbPath(path)] ?? null)).catch(() => {});
    return () => { live = false; };
  }, [path]);
  const style = { width: size, height: size };
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img src={url} alt="" loading="lazy" className="shrink-0 rounded-md border border-[color:var(--p-border)] bg-white object-cover" style={style} />;
  return <span className="grid shrink-0 place-items-center rounded-md border border-[color:var(--p-border)] bg-[color:var(--p-hint-bg)] text-xs text-[color:var(--p-text-faint)]" style={style} aria-hidden>▦</span>;
}

/** The one-line answer: name, size, location chip, stock. Most checks never open the part. */
export function PartLine({ p, right, photos = true }: { p: PartRow; right?: ReactNode; photos?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      {photos && <Thumb path={p.photo} />}
      <Link href={partHref(p.code)} className="min-w-0 flex-1 no-underline">
        <div className="truncate font-semibold text-[color:var(--p-text)]">{p.name}</div>
        <div className="truncate text-xs text-[color:var(--p-text-muted)]">{p.size_line || p.code}</div>
      </Link>
      <div className="flex max-w-[45%] shrink-0 flex-col items-end gap-1">
        <span className="flex items-center gap-1.5"><LowBadge level={p.low_level} /><StockNum p={p} /></span>
        <LocChip loc={p.loc} extra={p.more_locs} />
      </div>
      {right}
    </div>
  );
}

/** Bottom sheet on phones, centered dialog on desktop. */
export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    ref.current?.querySelector<HTMLElement>("input,button,select")?.focus();
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 md:items-center" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        className="portal-surface max-h-[90vh] w-full overflow-y-auto rounded-t-2xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl md:max-w-lg md:rounded-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="font-display text-xl font-bold text-[color:var(--p-text)]">{title}</h2>
          <button type="button" onClick={onClose} className="px-2 text-xl leading-none text-[color:var(--p-text-muted)]" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** A small "are you sure?" pop-up over everything, including an open Sheet. Esc or Cancel backs out. */
export function Confirm({ title, children, confirmLabel = "Delete", cancelLabel = "Cancel", busy, onConfirm, onCancel }: {
  title: ReactNode; children?: ReactNode; confirmLabel?: string; cancelLabel?: string; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  useEffect(() => {
    // Capture phase, so Esc closes only this and not the Sheet underneath.
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); onCancel(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" onClick={(e) => { e.stopPropagation(); onCancel(); }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}
        className="portal-surface w-full max-w-sm rounded-2xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-4 shadow-2xl">
        <h2 id="confirm-title" className="font-display text-lg font-bold text-[color:var(--p-text)]">{title}</h2>
        {children && <div className="mt-2 text-sm text-[color:var(--p-text-muted)]">{children}</div>}
        <div className="mt-4 flex justify-end gap-2">
          {/* Cancel gets focus, so Enter doesn't delete by accident. */}
          <button type="button" className={btnGhost} onClick={onCancel} autoFocus>{cancelLabel}</button>
          <button type="button" disabled={busy} onClick={onConfirm}
            className="rounded-lg bg-[#b91c1c] px-4 py-2 font-semibold text-white hover:bg-[#991b1b] disabled:opacity-60">{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- toast with Undo
type ToastMsg = { text: string; undo?: number; bad?: boolean; id: number };
let pushToast: ((t: Omit<ToastMsg, "id">) => void) | null = null;
export const toast = (t: Omit<ToastMsg, "id">) => pushToast?.(t);

export function Toaster({ onUndone }: { onUndone?: (r: MoveReply) => void }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  useEffect(() => {
    pushToast = (t) => setMsg({ ...t, id: Date.now() });
    return () => { pushToast = null; };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.undo ? 10000 : 4000);
    return () => clearTimeout(t);
  }, [msg]);
  if (!msg) return null;
  const undo = async () => {
    try {
      const r = await rpc<MoveReply>("inv_undo", { p_move: msg.undo });
      setMsg({ text: "Undone.", id: Date.now() });
      onUndone?.(r);
    } catch (e) { setMsg({ text: errMsg(e), bad: true, id: Date.now() }); }
  };
  return (
    <div role="status" className="fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-[#1f2937] px-4 py-3 text-sm text-white shadow-xl md:bottom-6">
      <span className={msg.bad ? "text-[#fca5a5]" : ""}>{msg.text}</span>
      {msg.undo && <button type="button" onClick={undo} className="font-bold uppercase tracking-wide text-[#e0c377]">Undo</button>}
    </div>
  );
}

// ---------------------------------------------------------------- Take / Add sheet
export interface StockTarget {
  id: string;
  name: string;
  unit: string;
  default_location_id: string | null;
  stock: { location_id: string; qty: number }[];
  is_virtual?: boolean;
}

const QUICK = [1, 5, 10];
const REASONS: Record<"take" | "add" | "count", string[]> = {
  take: ["Used on robot", "Used in build", "Broken / scrap", "Returned to vendor"],
  add: ["Received", "Returned", "Found", "Made in shop"],
  count: [],
};

export function StockSheet({ part, mode, onClose, onDone }: {
  part: StockTarget; mode: "take" | "add" | "count"; onClose: () => void; onDone: (r: MoveReply) => void;
}) {
  const { catalog } = useInv();
  const have = part.stock.filter((s) => s.qty > 0);
  const firstLoc = mode === "take"
    ? (have.find((s) => s.location_id === part.default_location_id) ?? have[0])?.location_id
    : part.default_location_id ?? have[0]?.location_id;
  const [n, setN] = useState(mode === "count" ? "" : "1");
  const [loc, setLoc] = useState(firstLoc ?? "");
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const atLoc = part.stock.find((s) => s.location_id === loc)?.qty ?? 0;
  const locs = treeOrder(catalog?.locations ?? []);
  const options = mode === "take" ? locs.filter((l) => have.some((h) => h.location_id === l.id)) : locs;
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await rpc<MoveReply>("inv_move", {
        p_part: part.id, p_location: loc || null, p_qty: Number(n), p_kind: mode, p_reason: reason,
      });
      onDone(r);
      toast({ text: mode === "count" ? `Count set to ${n}.` : `${mode === "take" ? "Took" : "Added"} ${n}. Now ${qty(r.available)} available.`, undo: r.move_id ?? undefined });
      onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const verb = mode === "take" ? "Take" : mode === "add" ? "Add" : "Set count";
  return (
    <Sheet title={`${verb} · ${part.name}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-3">
        <label className="grid gap-1">
          <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">{mode === "count" ? "Real count here" : "How many"}</span>
          <input type="number" inputMode="decimal" min={0} step="any" required value={n} onChange={(e) => setN(e.target.value)}
            className={`${inputCls} text-center font-mono text-3xl`} aria-label="Quantity" />
        </label>
        {mode !== "count" && (
          <div className="flex gap-2">
            {QUICK.map((q) => <button key={q} type="button" className={`${btnGhost} flex-1`} onClick={() => setN(String(q))}>{q}</button>)}
            {mode === "take" && atLoc > 0 && <button type="button" className={`${btnGhost} flex-1`} onClick={() => setN(String(atLoc))}>All {qty(atLoc)}</button>}
          </div>
        )}
        {!part.is_virtual && (
          <label className="grid gap-1">
            <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Location</span>
            <select value={loc} onChange={(e) => setLoc(e.target.value)} className={inputCls}>
              {!loc && <option value="">Pick a location</option>}
              {options.map((l) => (
                <option key={l.id} value={l.id}>{"  ".repeat(l.depth)}{l.code} · {l.name}
                  {part.stock.find((s) => s.location_id === l.id) ? ` (${qty(part.stock.find((s) => s.location_id === l.id)!.qty)})` : ""}</option>
              ))}
            </select>
          </label>
        )}
        {REASONS[mode].length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Reason (optional)">
            {REASONS[mode].map((r) => (
              <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(reason === r ? null : r)}
                className={`rounded-full border px-3 py-1.5 text-xs ${reason === r ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)] text-[color:var(--p-text)]"}`}>{r}</button>
            ))}
          </div>
        )}
        {err && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{err}</p>}
        <button type="submit" disabled={busy || n === ""} className={`${btnCta} ${bigBtn}`}>{busy ? "Saving…" : `${verb}${mode === "count" ? "" : ` ${n || ""}`}`}</button>
      </form>
    </Sheet>
  );
}

/** Small + / − pair for cards and bin views. Opens the sheet for anything but a quick 1. */
export function QuickPlusMinus({ p, onDone }: { p: PartRow; onDone: (r: MoveReply) => void }) {
  const { can } = useInv();
  const [busy, setBusy] = useState(false);
  if (!can("move_stock") || p.track_pieces) return null;
  const go = async (kind: "take" | "add") => {
    setBusy(true);
    try {
      const r = await rpc<MoveReply>("inv_move", { p_part: p.id, p_location: p.loc?.id ?? null, p_qty: 1, p_kind: kind });
      onDone(r);
      toast({ text: `${kind === "take" ? "Took" : "Added"} 1 · ${p.name}`, undo: r.move_id ?? undefined });
    } catch (e) { toast({ text: errMsg(e), bad: true }); } finally { setBusy(false); }
  };
  return (
    <span className="flex shrink-0 gap-1">
      <button type="button" disabled={busy} onClick={() => go("take")} className={`${btnSmall} min-h-9 min-w-9 text-base`} aria-label={`Take 1 ${p.name}`}>−</button>
      <button type="button" disabled={busy} onClick={() => go("add")} className={`${btnSmall} min-h-9 min-w-9 text-base`} aria-label={`Add 1 ${p.name}`}>+</button>
    </span>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="grid gap-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-[color:var(--p-hint-bg)]" />)}
    </div>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{children}</p> : null;
}
