"use client";
// The "Scan to open" card on a doc, and its printed labels.
import { useMemo, useState } from "react";
import { shortUrl, type DocFull } from "@/lib/docs";
import { errMsg } from "@/lib/inventory-client";
import { qrSvgPath } from "@/lib/qr";
import { TAPES, drawTape, printTape, tapePng, type TapeWidth } from "@/lib/tape-label";
import { btnCta, btnSmall, card, errorBox, inputCls, lbl, muted } from "./ui";

const KINDS = { card: "Paper card, 4 × 2 in.", strip: "Tape, with the title", mini: "Tape, just the code" } as const;
type Kind = keyof typeof KINDS;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function Qr({ text, className }: { text: string; className?: string }) {
  const { path, size } = useMemo(() => qrSvgPath(text), [text]);
  return <svg role="img" aria-label="QR code" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={`bg-white ${className ?? ""}`}><path d={path} fill="#221d1b" /></svg>;
}

function printCard(d: DocFull, url: string): boolean {
  const w = window.open("", "_blank", "width=640,height=420");
  if (!w) return false;
  const { path, size } = qrSvgPath(url);
  w.document.write(`<!doctype html><title>${esc(d.title)}</title><style>@page{margin:.4in}body{margin:0;font-family:system-ui,sans-serif;color:#000}.c{display:flex;align-items:center;gap:.16in;width:4in;height:2in;border:2px solid #000;border-radius:10px;padding:.14in;box-sizing:border-box}svg{width:1.55in;flex:none}h1{font-size:19px;line-height:1.2;margin:0 0 6px;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}p{margin:0;font-size:12px}</style>`
    + `<div class="c"><svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${path}"/></svg><div><h1>${esc(d.title)}</h1><p>Scan to open<br>${esc(url.replace(/^https?:\/\/(www\.)?/, ""))}</p></div></div>`);
  w.document.close(); w.focus();
  setTimeout(() => w.print(), 200);
  return true;
}

export function ScanCard({ d }: { d: DocFull }) {
  const url = shortUrl(d.code);
  const [open, setOpen] = useState(false), [kind, setKind] = useState<Kind>("card"), [tape, setTape] = useState<TapeWidth>(24), [text, setText] = useState(d.title), [err, setErr] = useState<string | null>(null);
  const image = () => drawTape({ qr: url, code: text.trim() || d.title, desc: "Scan to open" }, tape, kind === "mini" ? { kind: "mini", code: false } : { kind: "strip", length: "auto" });
  const print = () => {
    setErr(null);
    try { if (!(kind === "card" ? printCard({ ...d, title: text.trim() || d.title }, url) : printTape([image()], tape))) setErr("Your browser blocked the print window. Allow pop-ups for this site, then try again."); } catch (e) { setErr(errMsg(e)); }
  };
  const png = async () => {
    setErr(null);
    try { const a = document.createElement("a"); a.href = URL.createObjectURL(await tapePng(image().canvas)); a.download = `${d.code}-${tape}mm.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <div className={`${card} p-4 text-[13.5px]`}>
      <div className="flex items-center gap-4">
        <Qr text={url} className="size-[92px] shrink-0 rounded" />
        <div className="min-w-0"><b className="block text-[15px]">Scan to open</b><span className="block break-all font-mono text-[12.5px]">{url.replace(/^https?:\/\/(www\.)?/, "")}</span>
          {!open && <button type="button" className={`${btnSmall} mt-2`} onClick={() => setOpen(true)}>Print label</button>}</div>
      </div>
      {open && (
        <div className="mt-3.5 space-y-3 border-t border-[color:var(--t-line)] pt-3.5">
          <div><label htmlFor="ql-kind" className={`${lbl} mb-1 block`}>Label</label><select id="ql-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={inputCls}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          {kind !== "card" && <div><label htmlFor="ql-tape" className={`${lbl} mb-1 block`}>Tape width</label><select id="ql-tape" value={tape} onChange={(e) => setTape(Number(e.target.value) as TapeWidth)} className={inputCls}>{Object.values(TAPES).map((t) => <option key={t.mm} value={t.mm}>{t.label.split(",")[0]}</option>)}</select></div>}
          {kind !== "mini" && <div><label htmlFor="ql-text" className={`${lbl} mb-1 block`}>Words on it</label><input id="ql-text" value={text} maxLength={kind === "strip" ? 40 : 90} onChange={(e) => setText(e.target.value)} className={inputCls} /></div>}
          <div className="flex flex-wrap gap-2"><button type="button" className={btnCta} onClick={print}>Print</button>{kind !== "card" && <button type="button" className={btnSmall} onClick={png}>Save as PNG</button>}<button type="button" className={btnSmall} onClick={() => setOpen(false)}>Close</button></div>
          {err && <p role="alert" className={errorBox}>{err}</p>}
          <p className={`!mb-0 text-xs ${muted}`}>Print at 100% size. Whoever scans it signs in, and only sees the doc if it&apos;s shared with them.</p>
        </div>
      )}
    </div>
  );
}
