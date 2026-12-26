"use client";
// Cut stock: sheets and long stock tracked as measured pieces (design doc "Cut stock").
import { useEffect, useMemo, useState } from "react";
import { frac, longCut, parseLen, pieceSize, treeOrder, type MoveReply, type PartView } from "@/lib/inventory";
import { errMsg, rpc } from "@/lib/inventory-client";
import { useInv } from "./shell";
import { ErrorLine, Sheet, bigBtn, btnCta, btnGhost, inputCls, monoLabel, muted, toast } from "./ui";

interface Fit { id: string; code: string; len: number; width: number | null; full_size: boolean; location_id: string | null }
interface Rect { x: number; y: number; w: number; h: number }

/** Two straight-cut options for a w × l cut from the corner of a pw × pl piece, with positions for the picture. */
function options(pw: number, pl: number, w: number, l: number, kerf: number, scrapSide: number) {
  if (!(w <= pw && l <= pl) && l <= pw && w <= pl) [w, l] = [l, w];
  const r = (x: number) => Math.max(0, Math.round(x * 10000) / 10000);
  const restW = r(pw - w - (pw > w ? kerf : 0));
  const restL = r(pl - l - (pl > l ? kerf : 0));
  const build = (label: string, rects: Rect[]) => {
    const real = rects.filter((x) => x.w > 0 && x.h > 0);
    const big = (x: Rect) => Math.min(x.w, x.h) >= scrapSide;
    return { label, cut: { x: 0, y: 0, w, h: l }, keep: real.filter(big), scrap: real.filter((x) => !big(x)) };
  };
  return [
    build("First cut across", [{ x: w + kerf, y: 0, w: restW, h: l }, { x: 0, y: l + kerf, w: pw, h: restL }]),
    build("First cut along", [{ x: 0, y: l + kerf, w, h: restL }, { x: w + kerf, y: 0, w: restW, h: pl }]),
  ];
}

function R({ r, s, fill, stroke, dash }: { r: Rect; s: number; fill: string; stroke: string; dash?: boolean }) {
  return <rect x={r.x * s} y={r.y * s} width={r.w * s} height={r.h * s} fill={fill} stroke={stroke} strokeWidth={1} strokeDasharray={dash ? "3 2" : undefined} />;
}

function CutPicture({ pw, pl, o, on }: { pw: number; pl: number; o: ReturnType<typeof options>[number]; on: boolean }) {
  const s = 110 / Math.max(pw, pl);
  return (
    <svg width={pw * s + 2} height={pl * s + 2} viewBox={`-1 -1 ${pw * s + 2} ${pl * s + 2}`} aria-hidden className="mx-auto">
      <rect x={0} y={0} width={pw * s} height={pl * s} fill="none" stroke="currentColor" strokeOpacity={0.4} />
      <R r={o.cut} s={s} fill="#c9a24b" stroke="#a8842f" />
      {o.keep.map((r, i) => <R key={i} r={r} s={s} fill={on ? "#0f766e33" : "#0f766e1a"} stroke="#0f766e" />)}
      {o.scrap.map((r, i) => <R key={`s${i}`} r={r} s={s} fill="#94a3b833" stroke="#94a3b8" dash />)}
    </svg>
  );
}

/** initial: start from a build's cut list (the build page's Cut button). */
export function CutSheet({ v, initial, onClose, onDone }: {
  v: PartView; initial?: { len?: number | null; width?: number | null; build?: string }; onClose: () => void; onDone: (r: MoveReply) => void;
}) {
  const { catalog } = useInv();
  const sheet = v.part.shape === "sheet";
  const kerf = Number(catalog?.settings.kerf ?? 0.125);
  const scrapLen = Number(catalog?.settings.scrap_len ?? 6);
  const scrapSide = Number(catalog?.settings.scrap_side ?? 6);
  const [w, setW] = useState(initial?.width ? String(Number(initial.width)) : "");
  const [l, setL] = useState(initial?.len ? String(Number(initial.len)) : "");
  const [found, setFound] = useState<{ key: string; rows: Fit[] } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [opt, setOpt] = useState(0);
  const [keepLeft, setKeepLeft] = useState(true);
  const [other, setOther] = useState("");
  const [build, setBuild] = useState(initial?.build ?? "");
  const [builds, setBuilds] = useState<{ id: string; name: string; status: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string[] | null>(null);
  const cw = parseLen(w);
  const cl = parseLen(l);
  const want = cl && (!sheet || cw) ? `${cw}x${cl}` : null;
  const fits = want && found?.key === want ? found.rows : null;

  useEffect(() => { rpc<{ id: string; name: string; status: string }[]>("inv_builds_view").then((b) => setBuilds(b.filter((x) => x.status === "open"))).catch(() => {}); }, []);
  useEffect(() => {
    if (!want) return;
    const t = setTimeout(async () => {
      try {
        const { data, error } = await (await import("@/lib/inventory-client")).sb()
          .rpc("inv_fit_pieces", { p_part: v.part.id, p_len: cl, p_width: sheet ? cw : null });
        if (error) throw error;
        const rows = (data ?? []) as Fit[];
        setFound({ key: want, rows });
        setPick(rows[0]?.id ?? null);
      } catch (e) { setErr(errMsg(e)); }
    }, 250);
    return () => clearTimeout(t);
  }, [want, cw, cl, sheet, v.part.id]);

  const piece = fits?.find((f) => f.id === pick) ?? null;
  // Open cut lists for this part: tap one to fill in the size and the build.
  const todo = v.allocations.filter((a) => a.cut_count && a.cut_done < a.cut_count);
  const opts = useMemo(() => (sheet && piece && cw && cl ? options(Number(piece.width), Number(piece.len), cw, cl, kerf, scrapSide) : []), [sheet, piece, cw, cl, kerf, scrapSide]);
  const long = !sheet && piece && cl ? longCut(Number(piece.len), cl, kerf, scrapLen) : null;

  const keep = (): { len: number; width?: number }[] => {
    if (!sheet) {
      if (!long) return [];
      const left = long.keep[0]?.len ?? long.scrap[0]?.len;
      return left && keepLeft ? [{ len: left }] : [];
    }
    if (opt === 2) {
      // "Other": typed rectangles, e.g. "26 x 34, 48 x 62"
      return other.split(/[,;]/).map((s) => s.split(/[x×*]/).map((n) => parseLen(n)))
        .filter((a) => a.length === 2 && a[0] && a[1]).map(([a, b]) => ({ width: a!, len: b! }));
    }
    return (opts[opt]?.keep ?? []).map((r) => ({ width: r.w, len: r.h }));
  };

  const save = async () => {
    if (!piece || !cl) return;
    setBusy(true); setErr(null);
    try {
      const r = await rpc<MoveReply>("inv_cut", { p_piece: piece.id, p_cut_len: cl, p_cut_width: sheet ? cw : null, p_keep: keep(), p_build: build || null });
      onDone(r);
      setDone(r.codes ?? []);
      const k = r.counted;
      toast({ text: k?.cut_count ? `Cut from ${piece.code}. ${k.build}: ${k.cut_done} of ${k.cut_count} cut.`
        : k?.used ? `Cut from ${piece.code}. Counted against ${k.build}.` : `Cut from ${piece.code}.` });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  if (done) {
    return (
      <Sheet title="Cut saved" onClose={onClose}>
        {done.length ? (
          <p className="text-sm">Write these codes on the leftovers with a paint marker:
            <span className="mt-2 flex flex-wrap gap-2">{done.map((c) => <b key={c} className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 font-mono text-lg">{c}</b>)}</span></p>
        ) : <p className="text-sm">No leftovers kept.</p>}
        <button type="button" className={`${btnCta} mt-4 w-full`} onClick={onClose}>Done</button>
      </Sheet>
    );
  }

  return (
    <Sheet title={`Cut · ${v.part.name}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {todo.length > 0 && (
          <div className="grid gap-1">
            <span className={monoLabel}>Cut lists</span>
            <div className="flex flex-wrap gap-2">
              {todo.map((a) => {
                const on = build === a.build_id && cl === Number(a.cut_len) && (!sheet || cw === Number(a.cut_width));
                return (
                  <button key={a.id} type="button" aria-pressed={on}
                    onClick={() => { setBuild(a.build_id); setL(String(Number(a.cut_len))); if (sheet) setW(String(Number(a.cut_width))); }}
                    className={`rounded-lg border px-2 py-1 text-left text-xs ${on ? "border-[color:var(--p-cta-bg)] ring-2 ring-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border)]"}`}>
                    <b className="block">{a.build}</b>{a.cut_width ? `${frac(a.cut_width)} × ` : ""}{frac(a.cut_len)} in. · {a.cut_count! - a.cut_done} left
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {sheet && <label className="grid gap-1"><span className={monoLabel}>Width (in.)</span>
            <input value={w} onChange={(e) => setW(e.target.value)} inputMode="decimal" placeholder="22" className={inputCls} required /></label>}
          <label className={`grid gap-1 ${sheet ? "" : "col-span-2"}`}><span className={monoLabel}>{sheet ? "Length (in.)" : "Length needed (in.)"}</span>
            <input value={l} onChange={(e) => setL(e.target.value)} inputMode="decimal" placeholder={sheet ? "34" : "30"} className={inputCls} required /></label>
        </div>
        {fits && (fits.length ? (
          <label className="grid gap-1"><span className={monoLabel}>Piece (smallest that fits first)</span>
            <select value={pick ?? ""} onChange={(e) => setPick(e.target.value)} className={inputCls}>
              {fits.map((f, i) => {
                const loc = catalog?.locations.find((x) => x.id === f.location_id);
                return <option key={f.id} value={f.id}>{f.code} · {pieceSize(f)}{f.full_size ? " (full)" : ""}{loc ? ` · ${loc.code}` : ""}{i === 0 ? " · best fit" : ""}</option>;
              })}
            </select></label>
        ) : <p className="text-sm text-[color:var(--p-error-text)]">No piece is big enough. Add stock or order more.</p>)}
        {piece && sheet && opts.length > 0 && (
          <div className="grid gap-2">
            <span className={monoLabel}>How did you cut it? (kerf {frac(kerf)} in.)</span>
            <div className="grid grid-cols-2 gap-2">
              {opts.map((o, i) => (
                <button key={o.label} type="button" aria-pressed={opt === i} onClick={() => setOpt(i)}
                  className={`rounded-lg border p-2 text-left text-xs ${opt === i ? "border-[color:var(--p-cta-bg)] ring-2 ring-[color:var(--p-cta-bg)]" : "border-[color:var(--p-border)]"}`}>
                  <CutPicture pw={Number(piece.width)} pl={Number(piece.len)} o={o} on={opt === i} />
                  <b className="mt-1 block">{o.label}</b>
                  {o.keep.map((r, j) => <span key={j} className="block">Keep {frac(r.w)} × {frac(r.h)}</span>)}
                  {o.scrap.map((r, j) => <span key={j} className={`block ${muted}`}>Scrap {frac(r.w)} × {frac(r.h)}</span>)}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="radio" checked={opt === 2} onChange={() => setOpt(2)} /> Other: type the usable leftovers</label>
            {opt === 2 && <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="26 x 34, 48 x 62" className={inputCls} />}
          </div>
        )}
        {long && (
          <div className="rounded-lg bg-[color:var(--p-hint-bg)] p-3 text-sm">
            <p>{frac(Number(piece!.len))} in. − {frac(cl!)} in. − {frac(kerf)} in. kerf = <b>{long.label}</b></p>
            {(long.keep[0] || long.scrap[0]) && (
              <label className="mt-1 flex items-center gap-2"><input type="checkbox" checked={keepLeft && !!(long.keep[0] || long.scrap[0])} onChange={(e) => setKeepLeft(e.target.checked)} />
                Keep the leftover as a new piece{long.scrap[0] ? ` (under ${frac(scrapLen)} in., usually scrap)` : ""}</label>
            )}
          </div>
        )}
        {builds.length > 0 && (
          <label className="grid gap-1"><span className={monoLabel}>For a build (optional)</span>
            <select value={build} onChange={(e) => setBuild(e.target.value)} className={inputCls}>
              <option value="">No build</option>
              {builds.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
        )}
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`} disabled={busy || !piece}>{busy ? "Saving…" : "Save cut"}</button>
      </form>
    </Sheet>
  );
}

export function AddPiecesSheet({ v, onClose, onDone }: { v: PartView; onClose: () => void; onDone: (r: MoveReply) => void }) {
  const { catalog } = useInv();
  const sheet = v.part.shape === "sheet";
  const fullW = Number(v.part.size.w ?? 0);
  const fullL = Number(sheet ? v.part.size.h ?? 0 : v.part.size.len ?? 0);
  const [kind, setKind] = useState<"full" | "offcut">("full");
  const [n, setN] = useState("1");
  const [w, setW] = useState("");
  const [l, setL] = useState("");
  const [loc, setLoc] = useState(v.part.default_location_id ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const save = async () => {
    try {
      const r = await rpc<MoveReply>("inv_add_pieces", {
        p_part: v.part.id, p_location: loc || null, p_count: Number(n),
        p_len: kind === "full" ? null : parseLen(l), p_width: kind === "full" || !sheet ? null : parseLen(w),
      });
      onDone(r);
      setCodes(r.codes ?? []);
    } catch (e) { setErr(errMsg(e)); }
  };
  if (codes) {
    return (
      <Sheet title="Pieces added" onClose={onClose}>
        <p className="text-sm">Label them:</p>
        <span className="mt-2 flex flex-wrap gap-2">{codes.map((c) => <b key={c} className="rounded bg-[color:var(--p-hint-bg)] px-2 py-1 font-mono text-lg">{c}</b>)}</span>
        <button type="button" className={`${btnCta} mt-4 w-full`} onClick={onClose}>Done</button>
      </Sheet>
    );
  }
  return (
    <Sheet title={`Add · ${v.part.name}`} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex gap-2" role="group">
          <button type="button" aria-pressed={kind === "full"} onClick={() => setKind("full")} className={`${kind === "full" ? btnCta : btnGhost} flex-1`}>
            Full {sheet ? "sheet" : "length"}{fullL ? ` (${sheet ? `${frac(fullW)} × ${frac(fullL)}` : frac(fullL)} in.)` : ""}</button>
          <button type="button" aria-pressed={kind === "offcut"} onClick={() => setKind("offcut")} className={`${kind === "offcut" ? btnCta : btnGhost} flex-1`}>Measured offcut</button>
        </div>
        {kind === "offcut" && (
          <div className="grid grid-cols-2 gap-2">
            {sheet && <input value={w} onChange={(e) => setW(e.target.value)} placeholder="Width (in.)" inputMode="decimal" className={inputCls} required />}
            <input value={l} onChange={(e) => setL(e.target.value)} placeholder="Length (in.)" inputMode="decimal" className={`${inputCls} ${sheet ? "" : "col-span-2"}`} required />
          </div>
        )}
        <label className="grid gap-1"><span className={monoLabel}>How many</span>
          <input type="number" min={1} max={200} value={n} onChange={(e) => setN(e.target.value)} className={inputCls} /></label>
        <label className="grid gap-1"><span className={monoLabel}>Location</span>
          <select value={loc} onChange={(e) => setLoc(e.target.value)} className={inputCls}>
            <option value="">Default location</option>
            {treeOrder(catalog?.locations ?? []).map((x) => <option key={x.id} value={x.id}>{"  ".repeat(x.depth)}{x.code} · {x.name}</option>)}
          </select></label>
        <ErrorLine>{err}</ErrorLine>
        <button type="submit" className={`${btnCta} ${bigBtn}`}>Add {n}</button>
      </form>
    </Sheet>
  );
}
