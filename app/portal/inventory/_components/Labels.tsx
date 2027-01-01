"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { SITE_ORIGIN, labelUrl, locHex, partQr, partQrText, sizeLine, treeOrder, type PartQrKind, type PartRow, type Shape } from "@/lib/inventory";
import { errMsg, rpc, sb } from "@/lib/inventory-client";
import { qrSvgPath } from "@/lib/qr";
import { BIN_LENGTH_MM, TAPES, TAPE_FEED_MM, TAPE_MIN_CUT_MM, dotsToMm, drawTape, printTape, tapePng, type TapeImage, type TapeLayout, type TapeWidth } from "@/lib/tape-label";
import { InvPage, useInv } from "./shell";
import { ErrorLine, btnCta, btnSmall, card, inputCls, monoLabel, muted } from "./ui";

interface Label { kind: "p" | "l"; code: string; title: string; sub: string; color?: string; ipn?: string | null;
  /** Parts on tape: where it lives, its description and its size line. */
  loc?: string | null; desc?: string | null; size?: string | null }

const SIZES = {
  small: { label: "Small 1 × 2.625 in. (Avery 5160, 30 per sheet)", w: "2.625in", h: "1in", qr: "0.8in", cols: 3 },
  large: { label: "Large 2 × 4 in. (Avery 5163, 10 per sheet)", w: "4in", h: "2in", qr: "1.6in", cols: 2 },
} as const;

/** Label-maker tape, next to the sheets in the same Label size list. */
const TAPE_KINDS = {
  strip: "Bin strip: QR, part number, location, description",
  mini: "Mini part label: QR as big as possible",
} as const;
type Size = keyof typeof SIZES | keyof typeof TAPE_KINDS;
const isTape = (x: string): x is keyof typeof TAPE_KINDS => x in TAPE_KINDS;

/** What a tape label shows and the search results leave out: the description, and where the part lives. */
async function partExtras(code: string): Promise<{ desc: string | null; loc: string | null }> {
  const { data: p } = await sb().from("inv_parts").select("id, description, default_location_id").eq("code", code).maybeSingle();
  if (!p) return { desc: null, loc: null };
  // Same order as inv_part_row: home location, else the bin with the most, else where a cut piece is.
  let at = p.default_location_id as string | null;
  if (!at) at = (await sb().from("inv_part_stock").select("location_id").eq("part_id", p.id).order("qty", { ascending: false }).limit(1).maybeSingle()).data?.location_id ?? null;
  if (!at) at = (await sb().from("inv_pieces").select("location_id").eq("part_id", p.id).eq("status", "stock").not("location_id", "is", null).limit(1).maybeSingle()).data?.location_id ?? null;
  const loc = at ? (await sb().from("inv_locations").select("code").eq("id", at).maybeSingle()).data?.code ?? null : null;
  return { desc: p.description, loc };
}

const saveBlob = (name: string, blob: Blob) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** QR labels that encode a normal portal link: any phone camera opens the part or bin. */
export default function Labels() {
  const sp = useSearchParams();
  const { catalog, ready } = useInv();
  const [list, setList] = useState<Label[]>([]);
  const [size, setSize] = useState<Size>(() => { const t = sp.get("size") ?? ""; return isTape(t) ? t : "small"; });
  // What a part's QR holds: a portal link with or without the IPN and name (any phone camera opens it), or plain text.
  const [content, setContent] = useState<PartQrKind>("link");
  const [tape, setTape] = useState<TapeWidth>(18);
  const [length, setLength] = useState<"bin" | "auto">("bin");
  const [line2, setLine2] = useState<"desc" | "size" | "name">("desc");
  const [miniCode, setMiniCode] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PartRow[]>([]);

  const fillExtras = (code: string) => {
    partExtras(code).then((e) => setList((l) => l.map((x) => (x.kind === "p" && x.code === code ? { ...x, ...e } : x)))).catch(() => {});
  };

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
        if (data) setList((x) => (x.some((y) => y.code === data.code) ? x : [...x, { kind: "p", code: data.code, ipn: data.ipn, title: data.name, size: sizeLine(data.shape as Shape, data.size ?? {}), sub: sizeLine(data.shape as Shape, data.size ?? {}) || data.code }]));
        if (data) fillExtras(data.code);
      });
    }
  }, [ready, sp]);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<PartRow[]>("inv_search", { q, lim: 8 }).then(setHits).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const add = (x: Label) => setList((l) => (l.some((y) => y.kind === x.kind && y.code === x.code) ? l : [...l, x]));
  const onTape = isTape(size);
  const s = SIZES[onTape ? "small" : size];

  const strips = useMemo(() => {
    if (!isTape(size)) return [];
    const layout: TapeLayout = size === "strip" ? { kind: "strip", length } : { kind: "mini", code: miniCode };
    return list.map((x): { x: Label; image?: TapeImage; error?: string } => {
      // The link leaves out the IPN and name here: fewer characters means bigger QR squares, and it opens the same page.
      const qr = x.kind === "p" && content === "text" ? partQrText({ ipn: x.ipn, name: x.title }) : labelUrl(SITE_ORIGIN, x.kind, x.code);
      const desc = x.kind === "l" ? x.sub : line2 === "name" ? x.title : (line2 === "desc" && x.desc) || x.size || x.title;
      try { return { x, image: drawTape({ qr, code: x.ipn ?? x.code, loc: x.loc, desc }, tape, layout) }; }
      catch (e) { return { x, error: errMsg(e) }; }
    });
  }, [list, size, tape, length, line2, miniCode, content]);
  const images = strips.flatMap((y) => (y.image ? [y.image] : []));

  const savePng = async (which: typeof strips) => {
    setErr(null);
    try {
      for (const y of which) {
        if (!y.image) continue;
        saveBlob(`${y.x.ipn ?? y.x.code}-${size}-${tape}mm.png`, await tapePng(y.image.canvas));
        // Browsers can drop downloads started back to back.
        if (which.length > 1) await new Promise((res) => setTimeout(res, 250));
      }
    } catch (e) { setErr(errMsg(e)); }
  };
  const print = () => {
    setErr(null);
    if (!onTape) window.print();
    else if (!printTape(images, tape)) setErr("Your browser blocked the print window. Allow pop-ups for this site, then try again.");
  };

  return (
    <InvPage eyebrow="Labels" title="Print labels" sub="Pick parts and locations, then print on a label sheet or label-maker tape (set the print scale to 100%).">
      <div className="grid gap-4 print:hidden md:grid-cols-2">
        <section className={`${card} p-4`}>
          <h2 className="font-display text-lg font-bold">Parts</h2>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts to add" className={`${inputCls} mt-2`} />
          {(q.trim().length < 2 ? [] : hits).map((h) => (
            <button key={h.id} type="button" className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[color:var(--p-hint-bg)]"
              onClick={() => { add({ kind: "p", code: h.code, ipn: h.ipn, title: h.name, sub: h.size_line || h.code, size: h.size_line, loc: h.loc?.code }); fillExtras(h.code); setQ(""); }}>+ {h.name} <span className={muted}>{h.size_line}</span></button>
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
          <label className="grid min-w-0 gap-1"><span className={monoLabel}>Label size</span>
            <select value={size} onChange={(e) => setSize(e.target.value as Size)} className={inputCls}>
              <optgroup label="Label sheets">
                {Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </optgroup>
              <optgroup label="Label-maker tape (Brother P-touch)">
                {Object.entries(TAPE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </optgroup>
            </select></label>
          {onTape && (
            <label className="grid min-w-0 gap-1"><span className={monoLabel}>Tape width</span>
              <select value={tape} onChange={(e) => setTape(Number(e.target.value) as TapeWidth)} className={inputCls}>
                {Object.values(TAPES).map((t) => <option key={t.mm} value={t.mm}>{size === "strip" ? t.label : t.label.split(",")[0]}</option>)}
              </select></label>
          )}
          {size === "strip" && (
            <>
              <label className="grid min-w-0 gap-1"><span className={monoLabel}>Length</span>
                <select value={length} onChange={(e) => setLength(e.target.value as "bin" | "auto")} className={inputCls}>
                  <option value="bin">{BIN_LENGTH_MM} mm (2.75 in.), for a 4 in. wide shelf bin</option>
                  <option value="auto">As short as the text allows</option>
                </select></label>
              <label className="grid min-w-0 gap-1"><span className={monoLabel}>Second line</span>
                <select value={line2} onChange={(e) => setLine2(e.target.value as typeof line2)} className={inputCls}>
                  <option value="desc">Description</option>
                  <option value="size">Size only</option>
                  <option value="name">Part name</option>
                </select></label>
            </>
          )}
          {size === "mini" && (
            <label className="grid min-w-0 gap-1"><span className={monoLabel}>Shows</span>
              <select value={miniCode ? "code" : "qr"} onChange={(e) => setMiniCode(e.target.value === "code")} className={inputCls}>
                <option value="code">QR and part number (sideways)</option>
                <option value="qr">QR only</option>
              </select></label>
          )}
          <label className="grid min-w-0 gap-1"><span className={monoLabel}>Part QR holds</span>
            <select value={onTape && content === "link" ? "url" : content} onChange={(e) => setContent(e.target.value as PartQrKind)} className={inputCls}>
              {/* Tape has no room for the longer link, so it always prints the short one. */}
              {!onTape && <option value="link">Portal link with IPN and name (any phone camera opens it)</option>}
              <option value="url">{onTape ? "Portal link (any phone camera opens it)" : "Portal link only: bigger squares, easier to scan"}</option>
              <option value="text">Plain text: IPN and name (Scan page or other scanner apps)</option>
            </select></label>
          <button type="button" className={btnCta} disabled={onTape ? !images.length : !list.length} onClick={print}>Print {list.length} label{list.length === 1 ? "" : "s"}</button>
          {onTape && <button type="button" className={btnSmall} disabled={!images.length} onClick={() => savePng(strips)}>Download PNG{images.length > 1 ? "s" : ""}</button>}
          {list.length > 0 && <button type="button" className={btnSmall} onClick={() => setList([])}>Clear</button>}
        </div>
        <div className="md:col-span-2"><ErrorLine>{err}</ErrorLine></div>
      </div>

      {onTape && <TapeSheet strips={strips} tape={tape} onPng={(y) => savePng([y])} onRemove={(x) => setList((l) => l.filter((y) => y !== x))} />}
      {/* The sheet preview is real size (about 8 in. wide): it scrolls sideways on a phone instead of widening the page. */}
      {!onTape && <div className="mt-6 max-w-full overflow-x-auto print:mt-0 print:overflow-visible">
      <div className="grid w-max justify-start gap-0 bg-white text-black" style={{ gridTemplateColumns: `repeat(${s.cols}, ${s.w})` }}>
        {list.map((x) => {
          const { text, ecc } = x.kind === "l" ? { text: labelUrl(SITE_ORIGIN, "l", x.code), ecc: "M" as const }
            : partQr(content, { code: x.code, ipn: x.ipn, name: x.title });
          const { path, size: n } = qrSvgPath(text, ecc);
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
      </div></div>}
      <style>{`@media print { @page { margin: 0.5in 0.19in; } body * { visibility: hidden; } .print\\:mt-0, .print\\:mt-0 * { visibility: visible; } .print\\:mt-0 { position: absolute; left: 0; top: 0; } }`}</style>
    </InvPage>
  );
}

/** Live preview at twice the real size, blank ends and edges included, exactly as the dots will print. */
function TapeSheet({ strips, tape, onPng, onRemove }: {
  strips: { x: Label; image?: TapeImage; error?: string }[]; tape: TapeWidth;
  onPng: (y: { x: Label; image?: TapeImage }) => void; onRemove: (x: Label) => void;
}) {
  const mm = TAPES[tape].mm;
  const printed = dotsToMm(TAPES[tape].dots);
  const pct = (n: number, of: number) => `${(n / of) * 100}%`;
  return (
    <div className="mt-6 grid grid-cols-1 gap-5 print:hidden">
      {strips.map(({ x, image, error }) => (
        <div key={`${x.kind}${x.code}`} className="min-w-0">
          {image ? (
            <div className="relative max-w-full overflow-hidden rounded-sm border border-dashed border-gray-400 bg-white"
              style={{ width: `${image.lengthMm * 2}mm`, aspectRatio: `${image.lengthMm} / ${mm}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, nothing to optimize */}
              <img src={image.canvas.toDataURL("image/png")} alt={`Tape label for ${x.ipn ?? x.code}`} className="absolute max-w-none"
                style={{ left: pct(TAPE_FEED_MM, image.lengthMm), top: pct((mm - printed) / 2, mm), width: pct(dotsToMm(image.canvas.width), image.lengthMm), height: pct(printed, mm) }} />
            </div>
          ) : <ErrorLine>{`${x.ipn ?? x.code}: ${error}`}</ErrorLine>}
          <div className={`mt-1 flex flex-wrap items-center gap-2 text-xs ${muted}`}>
            {image && <span>{image.lengthMm.toFixed(0)} × {mm} mm · QR {image.qrMm.toFixed(1)} mm</span>}
            {image?.cut && <span>Second line is too long and was cut.</span>}
            {image && image.moduleMm < 0.4 && <span>QR squares are very small: use the portal link so phones can read it.</span>}
            {image && <button type="button" className={btnSmall} onClick={() => onPng({ x, image })}>PNG</button>}
            <button type="button" className={btnSmall} onClick={() => onRemove(x)} aria-label={`Remove ${x.ipn ?? x.code}`}>×</button>
          </div>
        </div>
      ))}
      {strips.length > 0 && (
        <div className={`max-w-prose text-xs ${muted}`}>
          <p>Shown at twice the real size.</p>
          <p className="mt-1"><b>PNG:</b> open it in P-touch Editor or send it to Brother&apos;s phone app, pick {mm} mm tape and keep it at full tape height.</p>
          <p className="mt-1"><b>Print:</b> choose the Brother printer, {mm} mm tape, scale 100% and no margins.</p>
          {strips.some((y) => y.image && y.image.lengthMm < TAPE_MIN_CUT_MM) && (
            <p className="mt-1">The PT-P710BT can&apos;t cut a piece shorter than {TAPE_MIN_CUT_MM} mm, so these come out with blank tape to trim.</p>
          )}
        </div>
      )}
    </div>
  );
}
