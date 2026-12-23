// Label-maker tape labels for Inventory (Brother TZe tape, PT-P710BT and other 180 dpi P-touch printers).
//
// Each label is drawn dot for dot at the printer's own 180 dpi, in pure black and white, and is exactly as
// tall as the area the print head can reach on that tape. So one image pixel is one printed dot, and every QR
// square is a whole number of dots: nothing gets resampled into blurry, hard-to-scan edges.
// Sizes are from Brother's Raster Command Reference for the PT-E550W / P750W / P710BT.
import { qrMatrix } from "@/lib/qr";

export const TAPE_DPI = 180;
/** Blank tape the printer always leaves before and after the printed part. */
export const TAPE_FEED_MM = 2;
/** The printer can't cut a piece shorter than this; anything shorter comes out with blank tape to trim. */
export const TAPE_MIN_CUT_MM = 24.5;
/** Label length for a 4 in. wide shelf bin (Uline S-13396: its molded label slot is 3 × 3/4 in.). */
export const BIN_LENGTH_MM = 70;
const MAX_LENGTH_MM = 150;

export const TAPES = {
  18: { mm: 18, dots: 112, label: "18 mm (0.70 in.), fits the bin's label slot" },
  24: { mm: 24, dots: 128, label: "24 mm (0.94 in.), sticks on the bin front" },
} as const;
export type TapeWidth = keyof typeof TAPES;

export interface TapeLabel {
  qr: string;
  /** IPN, or the part / location code. */
  code: string;
  /** Location code, against the right edge. */
  loc?: string | null;
  desc?: string | null;
}
export type TapeLayout =
  | { kind: "strip"; length: "bin" | "auto" }
  | { kind: "mini"; code: boolean };

export interface TapeImage {
  canvas: HTMLCanvasElement;
  /** Finished piece of tape, including the blank ends. */
  lengthMm: number;
  qrMm: number;
  /** Size of one QR square; under about 0.4 mm phones start to struggle. */
  moduleMm: number;
  /** The description didn't fit and ends in "…". */
  cut: boolean;
}

export const dotsToMm = (d: number) => (d / TAPE_DPI) * 25.4;
const mmToDots = (mm: number) => Math.round((mm / 25.4) * TAPE_DPI);
const FEED_DOTS = Math.floor((TAPE_FEED_MM / 25.4) * TAPE_DPI);

/** The QR with the biggest whole-dot squares that fits the tape. Level M unless L gives bigger squares. */
function fitQr(text: string, max: number) {
  const make = (ecc: "L" | "M") => {
    const m = qrMatrix(text, undefined, ecc);
    return { m, dot: Math.floor(max / m.length) };
  };
  const a = make("M"), b = make("L");
  const best = b.dot > a.dot ? b : a;
  if (best.dot < 1) throw new Error("Too much text for a QR code on this tape.");
  return { ...best, size: best.m.length * best.dot };
}

const FONT = "Arial, Helvetica, 'Liberation Sans', sans-serif";
const bold = (px: number) => `bold ${px}px ${FONT}`;
const plain = (px: number) => `${px}px ${FONT}`;

type Ctx = CanvasRenderingContext2D;
const widthOf = (c: Ctx, font: string, s: string) => { c.font = font; return Math.ceil(c.measureText(s).width); };

/** Cut to width with "…". */
function clip(c: Ctx, font: string, s: string, w: number) {
  if (widthOf(c, font, s) <= w) return s;
  let t = s;
  while (t && widthOf(c, font, `${t}…`) > w) t = t.slice(0, -1).trimEnd();
  return `${t}…`;
}

/** Word wrap into at most `max` lines; `cut` when something had to be left out. */
function wrap(c: Ctx, font: string, s: string, w: number, max: number): { lines: string[]; cut: boolean } {
  const lines: string[] = [];
  let line = "";
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && widthOf(c, font, next) > w) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  const kept = lines.length > max ? [...lines.slice(0, max - 1), lines.slice(max - 1).join(" ")] : lines;
  const out = kept.map((l) => clip(c, font, l, w));
  return { lines: out, cut: out.some((l, i) => l !== kept[i]) };
}

/** The description at the biggest size that fits without cutting it, else the smallest size, cut. */
function fitDesc(c: Ctx, s: string, w: number, h: number) {
  let last = { px: 0, lines: [] as string[], cut: false };
  for (let px = 24; px >= 16; px -= 2) {
    const max = Math.max(1, Math.floor(h / Math.round(px * 1.15)));
    last = { px, ...wrap(c, plain(px), s, w, max) };
    if (!last.cut) break;
  }
  return last;
}

/** Split a long IPN in two for the vertical text, after the dash nearest the middle. */
function halves(s: string): [string, string] {
  const mid = s.length / 2;
  let at = Math.ceil(mid);
  let far = Infinity;
  [...s].forEach((ch, i) => { if (ch === "-" && i + 1 < s.length && Math.abs(i + 1 - mid) < far) { far = Math.abs(i + 1 - mid); at = i + 1; } });
  // A dash right at one end would leave the other line nearly as long as before.
  if (far > s.length / 4) at = Math.ceil(mid);
  return [s.slice(0, at), s.slice(at)];
}

export function drawTape(label: TapeLabel, tape: TapeWidth, layout: TapeLayout): TapeImage {
  const h = TAPES[tape].dots;
  const qr = fitQr(label.qr, h);
  // A QR needs 4 blank squares around it. The printer's blank ends cover most of that.
  const quiet = qr.dot * 4;
  const edge = Math.max(0, quiet - FEED_DOTS);

  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) throw new Error("This browser can't draw labels.");
  // Setting the size clears the canvas, so all measuring happens first.
  const begin = (w: number) => {
    canvas.width = w; canvas.height = h;
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#000"; c.textBaseline = "alphabetic";
  };
  const textX = edge + qr.size + quiet;
  let cut = false;

  if (layout.kind === "mini") {
    if (!layout.code) begin(edge * 2 + qr.size);
    else {
      let px = 30;
      while (px > 16 && widthOf(c, bold(px), label.code) > h) px--;
      let lines = [label.code];
      if (widthOf(c, bold(px), label.code) > h) {
        lines = halves(label.code);
        px = 24;
        while (px > 9 && lines.some((l) => widthOf(c, bold(px), l) > h)) px--;
      }
      const lineH = Math.round(px * 0.95);
      begin(textX + lineH * lines.length);
      // Reads bottom to top, like the spine of a drawing.
      c.save();
      c.translate(textX, h); c.rotate(-Math.PI / 2);
      c.font = bold(px); c.textAlign = "center";
      lines.forEach((l, i) => c.fillText(l, h / 2, Math.round(px * 0.74) + i * lineH));
      c.restore();
    }
  } else {
    const desc = (label.desc ?? "").replace(/\s+/g, " ").trim();
    const loc = (label.loc ?? "").trim();
    const gap = 16;
    let codePx = tape === 24 ? 42 : 38;
    let locPx = Math.round(codePx * 0.72);
    const rowW = () => widthOf(c, bold(codePx), label.code) + (loc ? gap + widthOf(c, bold(locPx), loc) : 0);

    let w: number;
    if (layout.length === "bin") w = mmToDots(BIN_LENGTH_MM) - FEED_DOTS * 2 - textX;
    else {
      // As short as it can be with the top line at full size and the description on at most two lines.
      const most = mmToDots(MAX_LENGTH_MM) - FEED_DOTS * 2 - textX;
      w = Math.min(rowW(), most);
      // A short description stays on one line, as long as that keeps the label within the bin length.
      const one = widthOf(c, plain(24), desc);
      if (one <= mmToDots(BIN_LENGTH_MM) - FEED_DOTS * 2 - textX) w = Math.max(w, one);
      while (desc && w < most && wrap(c, plain(24), desc, w, 2).cut) w = Math.min(w + 8, most);
    }
    while (rowW() > w && codePx > 18) { codePx--; locPx = Math.max(16, Math.round(codePx * 0.72)); }

    const capH = Math.round(codePx * 0.74);
    const between = 10;
    const d = desc ? fitDesc(c, desc, w, h - capH - between) : null;
    cut = !!d?.cut;
    const lineH = d ? Math.round(d.px * 1.15) : 0;
    const block = capH + (d ? between + lineH * d.lines.length : 0);
    const top = Math.max(0, Math.floor((h - block) / 2));

    begin(textX + w);
    const locW = loc ? widthOf(c, bold(locPx), loc) : 0;
    c.textAlign = "left";
    const code = clip(c, bold(codePx), label.code, w - (loc ? locW + gap : 0));
    c.font = bold(codePx);
    c.fillText(code, textX, top + capH);
    if (loc) { c.font = bold(locPx); c.textAlign = "right"; c.fillText(loc, textX + w, top + capH); }
    if (d) {
      c.font = plain(d.px); c.textAlign = "left";
      d.lines.forEach((l, i) => c.fillText(l, textX, top + capH + between + Math.round(d.px * 0.85) + i * lineH));
    }
  }

  const qrY = Math.floor((h - qr.size) / 2);
  qr.m.forEach((row, y) => row.forEach((dark, x) => { if (dark) c.fillRect(edge + x * qr.dot, qrY + y * qr.dot, qr.dot, qr.dot); }));

  // The printer only has black or nothing: decide each dot here instead of letting its driver dither the grays.
  const img = c.getImageData(0, 0, canvas.width, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = img.data[i]! < 150 ? 0 : 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);

  return {
    canvas, cut,
    lengthMm: dotsToMm(canvas.width) + TAPE_FEED_MM * 2,
    qrMm: dotsToMm(qr.size), moduleMm: dotsToMm(qr.dot),
  };
}

// ---------------------------------------------------------------- PNG with its real size

function crc32(b: Uint8Array) {
  let crc = ~0;
  for (const x of b) {
    crc ^= x;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** PNG that says it is 180 dpi, so label software places it at its real size. */
export async function tapePng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) throw new Error("Couldn't make the PNG.");
  const png = new Uint8Array(await blob.arrayBuffer());
  const phys = new Uint8Array(21);
  const v = new DataView(phys.buffer);
  const perMeter = Math.round(TAPE_DPI / 0.0254);
  v.setUint32(0, 9);
  phys.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  v.setUint32(8, perMeter); v.setUint32(12, perMeter); phys[16] = 1; // dots per meter
  v.setUint32(17, crc32(phys.subarray(4, 17)));
  // It goes right after the header: 8 byte signature + 25 byte IHDR.
  return new Blob([png.slice(0, 33), phys, png.slice(33)], { type: "image/png" });
}

// ---------------------------------------------------------------- printing

/** One print page per label, each the size of its piece of tape. False when the browser blocked the window. */
export function printTape(images: TapeImage[], tape: TapeWidth): boolean {
  const w = window.open("", "_blank", "width=640,height=480");
  if (!w) return false;
  const mm = TAPES[tape].mm;
  const printed = dotsToMm(TAPES[tape].dots);
  const pages = images.map((x, i) => ({
    css: `@page l${i}{size:${x.lengthMm.toFixed(2)}mm ${mm}mm;margin:0}.l${i}{page:l${i};width:${x.lengthMm.toFixed(2)}mm}`,
    html: `<div class="l l${i}"><img src="${x.canvas.toDataURL("image/png")}" style="width:${dotsToMm(x.canvas.width).toFixed(3)}mm" alt=""></div>`,
  }));
  w.document.write(`<!doctype html><title>Tape labels</title><style>@page{margin:0}body{margin:0;background:#fff}`
    + `.l{height:${mm}mm;box-sizing:border-box;padding:${((mm - printed) / 2).toFixed(3)}mm 0 0 ${TAPE_FEED_MM}mm;overflow:hidden;break-after:page}.l:last-child{break-after:auto}`
    + `img{display:block;height:${printed.toFixed(3)}mm;image-rendering:pixelated}@media screen{.l{outline:1px dashed #999;margin:4mm}}`
    + `${pages.map((p) => p.css).join("")}</style>${pages.map((p) => p.html).join("")}`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
  return true;
}
