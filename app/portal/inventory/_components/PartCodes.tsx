"use client";
// Part codes: the part's own QR code (download / print), plus the barcodes and QR codes already on the
// packaging, linked so scanning them opens the part. Used on the part page (saves right away) and in the
// create / edit form (saved with the part).
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CODE_FORMATS, partQr, type PartCode, type PartQrKind, type PartView } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { qrSvgPath } from "@/lib/qr";
import { ErrorLine, Sheet, btnCta, btnGhost, btnSmall, card, inputCls, monoLabel, muted, toast } from "./ui";

const CameraScanner = dynamic(() => import("./Scanner"), { ssr: false });

/** A standalone SVG for download / print (white quiet zone of 4 modules, caption under it). */
function qrSvg({ path, size }: Qr, caption?: string) {
  const pad = 4;
  const full = size + pad * 2;
  const capH = caption ? 6 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full + capH}" width="${full * 8}" height="${(full + capH) * 8}" shape-rendering="crispEdges">`
    + `<rect width="${full}" height="${full + capH}" fill="#fff"/><path transform="translate(${pad} ${pad})" d="${path}" fill="#000"/>`
    + (caption ? `<text x="${full / 2}" y="${full + 3}" font-family="monospace" font-size="4" font-weight="bold" text-anchor="middle" fill="#000">${caption.replace(/[<&]/g, "")}</text>` : "")
    + `</svg>`;
}

function download(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function downloadPng(name: string, svg: string) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  c.toBlob((b) => b && download(name, b), "image/png");
}

function printQr(title: string, svg: string) {
  const w = window.open("", "_blank", "width=420,height=520");
  if (!w) return;
  w.document.write(`<!doctype html><title>${title.replace(/</g, "")}</title><style>@page{margin:0.5in}body{margin:0;display:grid;place-items:center;font-family:sans-serif}svg{width:2in;height:auto}</style>${svg}<p>${title.replace(/</g, "")}</p>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 200);
}

/**
 * The part's QR code. By default a portal link (phone camera or the Scan page opens the part; the IPN and
 * name ride along in the link). "Link only" leaves those out for bigger squares. "Plain text" holds just the
 * IPN and name, for other scanner apps.
 */
export function PartQr({ part, note }: { part: { code: string | null; ipn: string | null; name: string }; note?: ReactNode }) {
  const [kind, setKind] = useState<PartQrKind>("link");
  const [big, setBig] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = part.name.trim() || "Part";
  // A new part has no code yet, so its link can't exist before saving; plain text can.
  const { text, ecc } = partQr(kind, { code: part.code, ipn: part.ipn, name });
  const qr = qrSvgPath(text, ecc);
  const fileName = part.ipn ?? part.code ?? "part";
  const caption = part.ipn ?? name.slice(0, 40);
  return (
    <div className="flex flex-wrap items-start gap-4">
      <button type="button" onClick={() => setBig(true)} aria-label={`Show the QR code for ${part.ipn ?? name} full screen`}
        className="size-28 shrink-0 cursor-zoom-in overflow-hidden rounded border border-[color:var(--p-border)] bg-white">
        <QrPicture qr={qr} pad={2} className="size-full" />
      </button>
      {big && <QrViewer qr={qr} caption={caption} onClose={() => setBig(false)} />}
      <div className="grid min-w-0 flex-1 gap-1 text-sm">
        <div className={monoLabel}>IPN</div>
        {part.ipn ? <b className="break-all font-mono text-base">{part.ipn}</b> : <span className={muted}>No IPN yet.</span>}
        {note}
        <p className={`text-xs ${muted}`}>
          {!part.code ? "Preview. After you save, the QR becomes a link that opens this part from any phone camera."
            : kind === "text" ? `QR holds plain text: ${part.ipn ? "the IPN and the part name" : "the part name"}. The Scan page reads it; a phone camera only shows the text.`
            : kind === "url" ? "QR holds only the link, so its squares are bigger and easier to read from farther away. It opens this part like the full link does."
            : `QR opens this part in the portal from any phone camera or the Scan page (after signing in). It also carries ${part.ipn ? "the IPN and " : ""}the part name.`}
        </p>
        {part.code && (
          <label className="mt-1 grid gap-1"><span className={monoLabel}>QR holds</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as PartQrKind)} className={inputCls}>
              <option value="link">Portal link with IPN and name</option>
              <option value="url">Portal link only (bigger squares)</option>
              <option value="text">Plain text: IPN and name</option>
            </select></label>
        )}
        <div className="mt-1 flex flex-wrap gap-1.5">
          <button type="button" className={btnSmall} onClick={() => download(`${fileName}.svg`, new Blob([qrSvg(qr, caption)], { type: "image/svg+xml" }))}>SVG</button>
          <button type="button" className={btnSmall} onClick={() => downloadPng(`${fileName}.png`, qrSvg(qr, caption)).catch(() => setErr("Couldn't make the PNG."))}>PNG</button>
          <button type="button" className={btnSmall} onClick={() => printQr(part.ipn ? `${name} · ${part.ipn}` : name, qrSvg(qr, caption))}>Print</button>
          {part.code && <Link href={`/portal/inventory/labels?p=${encodeURIComponent(part.code)}`} className={btnSmall}>Label sheet</Link>}
          {part.code && <Link href={`/portal/inventory/labels?p=${encodeURIComponent(part.code)}&size=strip`} className={btnSmall}>Tape label</Link>}
        </div>
        <ErrorLine>{err}</ErrorLine>
      </div>
    </div>
  );
}

type Qr = ReturnType<typeof qrSvgPath>;

function QrPicture({ qr, pad, className }: { qr: Qr; pad: number; className: string }) {
  const full = qr.size + pad * 2;
  return (
    <svg viewBox={`${-pad} ${-pad} ${full} ${full}`} className={className} aria-hidden="true" shapeRendering="crispEdges">
      <rect x={-pad} y={-pad} width={full} height={full} fill="#fff" /><path d={qr.path} fill="#000" />
    </svg>
  );
}

/** The QR code full screen, easy to scan from another device. Esc, ✕ or a click anywhere outside the code closes. */
function QrViewer({ qr, caption, onClose }: { qr: Qr; caption: string; onClose: () => void }) {
  const openedAt = useRef(0);
  useEffect(() => { openedAt.current = Date.now(); }, []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/90 p-4" role="dialog" aria-modal="true" aria-label={`QR code for ${caption}`}
      // The time check skips the second half of a double-click on the small code.
      onClick={() => { if (Date.now() - openedAt.current >= 400) onClose(); }}>
      <button type="button" onClick={onClose} aria-label="Close"
        className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-black/60 text-xl text-white backdrop-blur hover:bg-black/80">✕</button>
      <div className="grid justify-items-center gap-3">
        <div className="overflow-hidden rounded-lg bg-white" onClick={(e) => e.stopPropagation()}>
          <QrPicture qr={qr} pad={4} className="block size-[min(88vw,70dvh)]" />
        </div>
        <b className="max-w-[88vw] break-all text-center font-mono text-lg text-white">{caption}</b>
        <p className="text-center text-xs text-white/60">Click or tap outside the code to close</p>
      </div>
    </div>
  );
}

/** One linked code in a list, with an optional remove button. */
export function CodeRow({ code, format, label, sub, onRemove }: { code: string; format: string | null; label: string | null; sub?: string | null; onRemove?: () => void }) {
  return (
    <li className="flex items-center justify-between gap-2 py-1.5">
      <span className="min-w-0">
        <span className="block break-all font-mono">{code}</span>
        <span className={`block text-xs ${muted}`}>{[label, format ? CODE_FORMATS[format] ?? format : null, sub].filter(Boolean).join(" · ")}</span>
      </span>
      {onRemove && <button type="button" className={btnSmall} onClick={onRemove} aria-label={`Remove code ${code}`}>×</button>}
    </li>
  );
}

/** Part page card: saves each change right away. */
export default function PartCodes({ v, canEdit, onCodes }: { v: PartView; canEdit: boolean; onCodes: (codes: PartCode[]) => void }) {
  const p = v.part;
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const remove = async (c: PartCode) => {
    setErr(null);
    try { onCodes(await rpc<PartCode[]>("inv_remove_code", { p_id: c.id })); toast({ text: "Code removed" }); } catch (e) { setErr(errMsg(e)); }
  };

  return (
    <section className={`${card} p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Codes</h2>
        {canEdit && <button type="button" className={btnSmall} onClick={() => setAdding(true)}>+ Barcode / QR</button>}
      </div>
      <div className="mt-2">
        <PartQr part={p} note={!p.ipn && (
          <p className={`text-xs ${muted}`}>
            {p.ipn_suffix && !v.ipn_prefix ? `Number ${p.ipn_suffix} is set, but this category has no IPN abbreviation yet (a Lead adds it in Settings).` : null}{" "}
            {canEdit && !(p.ipn_suffix && !v.ipn_prefix) && <Link href={`/portal/inventory/new?edit=${encodeURIComponent(p.code)}`} className="underline">Add an IPN in Edit details</Link>}
          </p>
        )} />
      </div>

      <div className="mt-4 border-t border-[color:var(--p-border)] pt-3">
        <div className={monoLabel}>Linked barcodes and QR codes</div>
        {v.codes.length ? (
          <ul className="mt-1 divide-y divide-[color:var(--p-border)] text-sm">
            {v.codes.map((c) => <CodeRow key={c.id} code={c.code} format={c.format} label={c.label} sub={c.who} onRemove={canEdit ? () => remove(c) : undefined} />)}
          </ul>
        ) : <p className={`mt-1 text-sm ${muted}`}>None yet. Link the barcode on the bag or box, so scanning it opens this part.</p>}
      </div>
      <ErrorLine>{err}</ErrorLine>

      {adding && (
        <AddCodeSheet onClose={() => setAdding(false)} onSubmit={async (code, format, label) => {
          onCodes(await rpc<PartCode[]>("inv_add_code", { p_part: p.id, p_code: code, p_format: format, p_label: label }));
          setAdding(false);
          toast({ text: "Code linked" });
        }} />
      )}
    </section>
  );
}

/** Scan (camera), type, or use a USB scanner to pick a code. onSubmit throws to show an error. */
export function AddCodeSheet({ onClose, onSubmit, saveLabel = "Link code" }: {
  onClose: () => void; onSubmit: (code: string, format: string, label: string | null) => Promise<void> | void; saveLabel?: string;
}) {
  const [round, setRound] = useState(0);
  const [code, setCode] = useState("");
  const [format, setFormat] = useState("typed");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scannedNow = format !== "typed" && !!code;

  const save = async () => {
    setBusy(true); setErr(null);
    try { await onSubmit(code.trim(), format, label.trim() || null); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet title="Link a barcode or QR code" onClose={onClose}>
      <div className="grid gap-3">
        {!scannedNow && <CameraScanner key={round} square={false} onScan={(value, fmt) => { setCode(value); setFormat(fmt || "typed"); }} />}
        {/* Not a nested <form>: the sheet can open inside the part form. */}
        <div className="grid gap-3">
          <label className="grid gap-1"><span className={monoLabel}>Code</span>
            <input value={code} onChange={(e) => { setCode(e.target.value); setFormat("typed"); }} placeholder="Scan above, type it, or use a USB scanner"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (code.trim()) save(); } }}
              autoComplete="off" className={`${inputCls} font-mono`} /></label>
          {scannedNow && <p className={`text-xs ${muted}`}>Read a {CODE_FORMATS[format] ?? format} code. <button type="button" className="underline" onClick={() => { setCode(""); setFormat("typed"); setRound((r) => r + 1); }}>Scan again</button></p>}
          <label className="grid gap-1"><span className={monoLabel}>Label (optional)</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="REV bag, McMaster box"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (code.trim()) save(); } }} className={inputCls} /></label>
          <ErrorLine>{err}</ErrorLine>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { if (code.trim()) save(); }} disabled={busy || !code.trim()} className={btnCta}>{busy ? "Saving…" : saveLabel}</button>
            <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
