// Finds and reads the lines of text in a photo. Runs inside worker.ts, on the member's own device.
// Two small PaddleOCR models: one finds where the text is, the other reads one line at a time.
import type { InferenceSession, Tensor } from "onnxruntime-web/wasm";

/** A piece of text and where it sits, in pixels of the picture. */
export interface Piece { text: string; score: number; x0: number; x1: number; y0: number; y1: number }

interface Box { cx: number; cy: number; w: number; h: number; angle: number }
type NewTensor = (data: Float32Array, dims: number[]) => Tensor;
export interface Models { find: InferenceSession; read: InferenceSession; tensor: NewTensor }

// What the reading model can output: class 0 is "nothing", then these, then a space.
const LETTERS = "0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~!\"#$%&'()*+,-./ ";

const OVERVIEW_PIXELS = 500_000;  // a quick look, to find the receipt in the photo
const DETAIL_PIXELS = 1_300_000;  // the closer look
const LINE_HEIGHT = 48;           // what the reading model expects
const MAX_LINES = 160;

const canvas = (w: number, h: number) => {
  const c = new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  return { c, g };
};

/** Pixels as the models want them: blue, green, red planes, scaled. */
function planes(d: Uint8ClampedArray, n: number, mean: number[], std: number[]): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) out[k * n + i] = (d[i * 4 + 2 - k] / 255 - mean[k]) / std[k];
  }
  return out;
}

/** Where the text is, in pixels of `src`. */
async function findText(m: Models, src: OffscreenCanvas, maxPixels: number): Promise<Box[]> {
  const scale = Math.min(1.5, Math.sqrt(maxPixels / (src.width * src.height)));
  const W = Math.max(32, Math.round((src.width * scale) / 32) * 32);
  const H = Math.max(32, Math.round((src.height * scale) / 32) * 32);
  const { g } = canvas(W, H);
  g.drawImage(src, 0, 0, W, H);
  const input = m.tensor(planes(g.getImageData(0, 0, W, H).data, W * H, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]), [1, 3, H, W]);
  const map = Object.values(await m.find.run({ [m.find.inputNames[0]]: input }))[0].data as Float32Array;

  // Group neighbouring "text" pixels, then fit a tilted box around each group.
  const seen = new Uint8Array(W * H), stack: number[] = [], groups: { pts: number[]; angle: number; long: number }[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || map[s] < 0.3) continue;
    const pts: number[] = [];
    let sum = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % W;
      pts.push(p); sum += map[p];
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q >= 0 && q < W * H && !seen[q] && map[q] >= 0.3) { seen[q] = 1; stack.push(q); }
      }
    }
    if (pts.length < 12 || sum / pts.length < 0.5) continue;
    let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    for (const p of pts) { mx += p % W; my += (p / W) | 0; }
    mx /= pts.length; my /= pts.length;
    for (const p of pts) { const dx = (p % W) - mx, dy = ((p / W) | 0) - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const spread = Math.hypot(xx - yy, 2 * xy);
    groups.push({ pts, angle: 0.5 * Math.atan2(2 * xy, xx - yy), long: Math.sqrt((xx + yy + spread) / Math.max(1, xx + yy - spread)) });
  }

  // Short words don't show their own tilt, so they take the usual one.
  const tilts = groups.filter((b) => b.long > 5 && Math.abs(b.angle) < 0.6).map((b) => b.angle).sort((a, b) => a - b);
  const usual = tilts.length ? tilts[tilts.length >> 1] : 0;
  const sx = src.width / W, sy = src.height / H;
  return groups.map(({ pts, angle, long }) => {
    const a = long > 5 ? angle : usual, cos = Math.cos(a), sin = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pts) {
      const x = p % W, y = (p / W) | 0, u = x * cos + y * sin, v = y * cos - x * sin;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0 + 1, h = v1 - v0 + 1, grow = (w * h * 1.6) / (w + h); // the model marks only the middle of each line
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    return { cx: (u * cos - v * sin) * sx, cy: (u * sin + v * cos) * sy, w: (w + grow) * sx, h: (h + grow) * sy, angle: a };
  });
}

/** Reads one line of text out of the picture. */
async function readLine(m: Models, src: OffscreenCanvas, b: Box): Promise<{ text: string; score: number }> {
  const s = LINE_HEIGHT / b.h, W = Math.max(16, Math.min(2400, Math.round(b.w * s)));
  const { g } = canvas(W, LINE_HEIGHT);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, LINE_HEIGHT);
  g.translate(W / 2, LINE_HEIGHT / 2);
  g.scale(s, s);
  g.rotate(-b.angle);
  g.drawImage(src, -b.cx, -b.cy);
  const half = [0.5, 0.5, 0.5];
  const input = m.tensor(planes(g.getImageData(0, 0, W, LINE_HEIGHT).data, W * LINE_HEIGHT, half, half), [1, 3, LINE_HEIGHT, W]);
  const out = Object.values(await m.read.run({ [m.read.inputNames[0]]: input }))[0];
  const p = out.data as Float32Array, [, steps, classes] = out.dims;
  let text = "", sum = 0, n = 0, last = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    for (let k = 1; k < classes; k++) if (p[t * classes + k] > p[t * classes + best]) best = k;
    if (best && best !== last) { text += LETTERS[best - 1] ?? " "; sum += p[t * classes + best]; n++; }
    last = best;
  }
  return { text: text.trim(), score: n ? sum / n : 0 };
}

function turned(src: OffscreenCanvas, quarter: number): OffscreenCanvas {
  if (!quarter) return src;
  const side = quarter % 2 === 1;
  const { c, g } = canvas(side ? src.height : src.width, side ? src.width : src.height);
  g.translate(c.width / 2, c.height / 2);
  g.rotate((quarter * Math.PI) / 2);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** How clearly a few of the longest lines read, to tell which way up the photo is. */
async function clarity(m: Models, src: OffscreenCanvas, boxes: Box[]): Promise<number> {
  const some = boxes.filter((b) => b.w > b.h * 2).sort((a, b) => b.w / b.h - a.w / a.h).slice(0, 6);
  if (!some.length) return 0;
  let sum = 0;
  for (const b of some) sum += (await readLine(m, src, b)).score;
  return sum / some.length;
}

export async function readPhoto(m: Models, photo: ImageBitmap): Promise<Piece[]> {
  const full = canvas(photo.width, photo.height);
  full.g.fillStyle = "#fff";
  full.g.fillRect(0, 0, photo.width, photo.height);
  full.g.drawImage(photo, 0, 0);
  let src = full.c;

  let boxes = await findText(m, src, OVERVIEW_PIXELS);
  if (!boxes.length) return [];
  const tall = boxes.filter((b) => b.h > b.w * 1.5 || Math.abs(b.angle) > 0.9).length > boxes.length / 2;
  let best = tall ? 0 : await clarity(m, src, boxes);
  if (best < 0.75) {
    const upright = src;
    for (const q of tall ? [1, 3] : [2]) {
      const t = turned(upright, q), tb = await findText(m, t, OVERVIEW_PIXELS), score = await clarity(m, t, tb);
      if (score > best) { best = score; src = t; boxes = tb; }
    }
  }

  // Cut away the table around the receipt, then look again up close.
  const pad = 0.03 * Math.max(src.width, src.height);
  const x0 = Math.max(0, Math.min(...boxes.map((b) => b.cx - b.w / 2)) - pad), x1 = Math.min(src.width, Math.max(...boxes.map((b) => b.cx + b.w / 2)) + pad);
  const y0 = Math.max(0, Math.min(...boxes.map((b) => b.cy - b.h / 2)) - pad), y1 = Math.min(src.height, Math.max(...boxes.map((b) => b.cy + b.h / 2)) + pad);
  const cut = canvas(x1 - x0, y1 - y0);
  cut.g.drawImage(src, -x0, -y0);
  const found = (await findText(m, cut.c, DETAIL_PIXELS)).sort((a, b) => a.cy - b.cy).slice(0, MAX_LINES);

  const tilt = found.map((b) => b.angle).sort((a, b) => a - b)[found.length >> 1] ?? 0;
  const cos = Math.cos(tilt), sin = Math.sin(tilt), pieces: Piece[] = [];
  for (const b of found) {
    const { text, score } = await readLine(m, cut.c, b);
    if (!text || score < 0.5) continue;
    const u = b.cx * cos + b.cy * sin, v = b.cy * cos - b.cx * sin; // straightened
    pieces.push({ text, score, x0: u - b.w / 2, x1: u + b.w / 2, y0: v - b.h / 2, y1: v + b.h / 2 });
  }
  return pieces;
}

/**
 * A Bambu Lab order page lists the items twice, side by side: without prices on the left, with prices under "Payment Details"
 * on the right. Read straight across, the two get mixed up, so below that heading only the right side is kept.
 */
function withoutSideColumn(pieces: Piece[]): Piece[] {
  const head = pieces.find((p) => /^payment details$/i.test(p.text.trim()));
  if (!head || !pieces.some((p) => /^items ordered/i.test(p.text.trim()) && p.x1 < head.x0)) return pieces;
  const edge = head.x0 - (head.y1 - head.y0);
  return pieces.filter((p) => p.y1 < head.y0 - (head.y1 - head.y0) || p.x0 >= edge);
}

/** Puts pieces that sit side by side on one line, left to right. Two spaces mark a gap. */
export function toLines(all: Piece[]): string[] {
  const pieces = withoutSideColumn(all);
  const rows: Piece[][] = [];
  const mid = (p: Piece) => (p.y0 + p.y1) / 2;
  for (const p of [...pieces].sort((a, b) => a.x0 - b.x0)) {
    let row: Piece[] | null = null, near = Infinity;
    for (const r of rows) {
      const end = r[r.length - 1], d = Math.abs(mid(end) - mid(p));
      const overlap = Math.min(end.x1, p.x1) - p.x0;
      if (d < near && d < 0.55 * Math.min(end.y1 - end.y0, p.y1 - p.y0) && overlap < 0.3 * (p.x1 - p.x0)) { row = r; near = d; }
    }
    if (row) row.push(p); else rows.push([p]);
  }
  const top = (r: Piece[]) => r.reduce((s, p) => s + mid(p), 0) / r.length;
  return rows.sort((a, b) => top(a) - top(b)).map((r) => r.map((p) => p.text).join("  "));
}
