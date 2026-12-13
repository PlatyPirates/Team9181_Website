"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { SITE_ORIGIN, labelUrl, locHex, partQrText, partQrUrl, sizeLine, treeOrder, type PartRow, type Shape } from "@/lib/inventory";
import { rpc, sb } from "@/lib/inventory-client";
import { qrSvgPath } from "@/lib/qr";
import { InvPage, useInv } from "./shell";
import { btnCta, btnSmall, card, inputCls, monoLabel, muted } from "./ui";


interface Label { kind: "p" | "l"; code: string; title: string; sub: string; color?: string; ipn?: string | null }

const SIZES = {
  small: { label: "Small 1 × 2.625 in. (Avery 5160, 30 per sheet)", w: "2.625in", h: "1in", qr: "0.8in", cols: 3 },
  large: { label: "Large 2 × 4 in. (Avery 5163, 10 per sheet)", w: "4in", h: "2in", qr: "1.6in", cols: 2 },
} as const;

/** QR labels that encode a normal portal link: any phone camera opens the part or bin. */
export default function Labels() {
  const sp = useSearchParams();
  const { catalog, ready } = useInv();
  const [list, setList] = useState<Label[]>([]);
  const [size, setSize] = useState<keyof typeof SIZES>("small");
  // What a part's QR holds: a portal link carrying the IPN and name (any phone camera opens it), or plain text.
  const [content, setContent] = useState<"link" | "text">("link");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartRow[]>([]);

  // ?l=CODE (from a bin page) starts the sheet with that label: set once, while rendering.
  const [seeded, setSeeded] = useState(false);
  if (!seeded && catalog) {
    setSeeded(true);
    const loc = catalog.locations.find((x) => x.code === sp.get("l"));
    if (loc) setList((x) => [...x, { kind: "l", code: loc.code, title: loc.code, sub: loc.name, color: locHex(loc.eff_color) }]);
  }
  // ?p=CODE (from a part page) needs the part's name first.
  useEffect(() => {
    if (!ready) return;
    const p = sp.get("p");
    if (p) {
      sb().from("inv_parts").select("code, ipn, name, shape, size").eq("code", p).maybeSingle().then(({ data }) => {
        if (data) setList((x) => (x.some((y) => y.code === data.code) ? x : [...x, { kind: "p", code: data.code, ipn: data.ipn, title: data.name, sub: sizeLine(data.shape as Shape, data.size ?? {}) || data.code }]));
      });
    }
  }, [ready, sp]);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<PartRow[]>("inv_search", { q, lim: 8 }).then(setHits).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const add = (x: Label) => setList((l) => (l.some((y) => y.kind === x.kind && y.code === x.code) ? l : [...l, x]));
  const s = SIZES[size];
  return (
    <InvPage eyebrow="Labels" title="Print labels" sub="Pick parts and locations, then print on a label sheet (set the print scale to 100%).">
      <div className="grid gap-4 print:hidden md:grid-cols-2">
        <section className={`${card} p-4`}>
          <h2 className="font-display text-lg font-bold">Parts</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts to add" className={`${inputCls} mt-2`} />
          {(q.trim().length < 2 ? [] : hits).map((h) => (
            <button key={h.id} type="button" className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[color:var(--p-hint-bg)]"
              onClick={() => { add({ kind: "p", code: h.code, ipn: h.ipn, title: h.name, sub: h.size_line || h.code }); setQ(""); }}>+ {h.name} <span className={muted}>{h.size_line}</span></button>
          ))}
        </section>
        <section className={`${card} p-4`}>
          <h2 className="font-display text-lg font-bold">Locations</h2>
          <div className="mt-2 max-h-56 overflow-y-auto">
            {treeOrder(catalog?.locations ?? []).map((l) => (
              <label key={l.id} className="flex items-center gap-2 py-0.5 text-sm" style={{ paddingLeft: `${l.depth}rem` }}>
                <input type="checkbox" checked={list.some((x) => x.kind === "l" && x.code === l.code)}
                  onChange={(e) => (e.target.checked ? add({ kind: "l", code: l.code, title: l.code, sub: l.name, color: locHex(l.eff_color) })
                    : setList((x) => x.filter((y) => !(y.kind === "l" && y.code === l.code))))} />
                <b className="font-mono">{l.code}</b> {l.name}
              </label>
            ))}
          </div>
        </section>
        <div className="flex flex-wrap items-end gap-2 md:col-span-2">
          <label className="grid gap-1"><span className={monoLabel}>Label size</span>
            <select value={size} onChange={(e) => setSize(e.target.value as keyof typeof SIZES)} className={inputCls}>
              {Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select></label>
          <label className="grid gap-1"><span className={monoLabel}>Part QR holds</span>
            <select value={content} onChange={(e) => setContent(e.target.value as "link" | "text")} className={inputCls}>
              <option value="link">Portal link with IPN and name (any phone camera opens it)</option>
              <option value="text">Plain text: IPN and name (Scan page or other scanner apps)</option>
            </select></label>
          <button type="button" className={btnCta} disabled={!list.length} onClick={() => window.print()}>Print {list.length} label{list.length === 1 ? "" : "s"}</button>
          {list.length > 0 && <button type="button" className={btnSmall} onClick={() => setList([])}>Clear</button>}
        </div>
      </div>

      <div className="mt-6 grid justify-start gap-0 bg-white text-black print:mt-0" style={{ gridTemplateColumns: `repeat(${s.cols}, ${s.w})` }}>
        {list.map((x) => {
          const text = x.kind === "l" ? labelUrl(SITE_ORIGIN, "l", x.code)
            : content === "text" ? partQrText({ ipn: x.ipn, name: x.title }) : partQrUrl({ code: x.code, ipn: x.ipn, name: x.title });
          const { path, size: n } = qrSvgPath(text);
          return (
            <div key={`${x.kind}${x.code}`} className="group relative flex items-center gap-2 overflow-hidden border border-dashed border-gray-300 px-2 print:border-0"
              style={{ width: s.w, height: s.h, borderLeft: x.color ? `8px solid ${x.color}` : undefined, breakInside: "avoid" }}>
              <svg viewBox={`0 0 ${n} ${n}`} style={{ width: s.qr, height: s.qr }} className="shrink-0" role="img" aria-label={`QR code for ${x.code}`} shapeRendering="crispEdges">
                <rect width={n} height={n} fill="#fff" /><path d={path} fill="#000" />
              </svg>
              <div className="min-w-0 leading-tight">
                <div className={`${size === "large" ? "text-lg" : "text-[11px]"} line-clamp-2 font-bold`}>{x.title}</div>
                <div className={`${size === "large" ? "text-sm" : "text-[9px]"} line-clamp-2`}>{x.sub}</div>
                <div className={`${size === "large" ? "text-sm" : "text-[9px]"} font-mono font-bold`}>{x.ipn ?? x.code}</div>
              </div>
              <button type="button" onClick={() => setList((l) => l.filter((y) => y !== x))} aria-label={`Remove ${x.code}`}
                className="absolute right-1 top-0 text-gray-400 print:hidden">×</button>
            </div>
          );
        })}
      </div>
      <style>{`@media print { @page { margin: 0.5in 0.19in; } body * { visibility: hidden; } .print\\:mt-0, .print\\:mt-0 * { visibility: visible; } .print\\:mt-0 { position: absolute; left: 0; top: 0; } }`}</style>
    </InvPage>
  );
}
