// Entries and event data as QR codes. JSON is squeezed, written in base 45 (QR's compact letters-and-digits
// mode), and cut into numbered pieces. Each piece reads: SCT1/<check>/<piece>/<pieces>/<data>
import qrcode from "qrcode-generator";
import type { Bundle, Entry } from "./scouting";
import type { PlanData } from "./scouting-metrics";

export type Parcel = { t: "e"; x: EntryRow[] } | { t: "b"; b: Omit<Bundle, "hash"> } | { t: "p"; ev: string; m: string; p: PlanData };
type EntryRow = [string, string, Entry["kind"], string | null, number | null, string | null, string | null, string, string | null, number | null, Record<string, unknown>, string | null, number];

export const packEntries = (es: Entry[]): Parcel => ({ t: "e", x: es.map((e) => [e.id, e.event, e.kind, e.match, e.team, e.station, e.scout, e.name, e.pack, e.packv, e.data, e.replaces, e.at]) });
export const unpackEntries = (x: EntryRow[]): Entry[] =>
  x.map(([id, event, kind, match, team, station, scout, name, pack, packv, data, replaces, at]) => ({ id, event, kind, match, team, station, scout, name, pack, packv, data, replaces, at }));

const ABC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
export function toBase45(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 2) {
    const two = i + 1 < b.length;
    let n = two ? b[i]! * 256 + b[i + 1]! : b[i]!;
    for (let k = 0; k < (two ? 3 : 2); k++) { s += ABC[n % 45]; n = Math.floor(n / 45); }
  }
  return s;
}
export function fromBase45(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 3) {
    const c = [...s.slice(i, i + 3)].map((ch) => ABC.indexOf(ch));
    const n = c.reduce((sum, v, k) => sum + v * 45 ** k, 0);
    if (c.includes(-1) || c.length === 1 || n > (c.length === 3 ? 65535 : 255)) throw new Error("bad code");
    if (c.length === 3) out.push(n >> 8);
    out.push(n & 255);
  }
  return Uint8Array.from(out);
}

function crc32(b: Uint8Array): string {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
  return (~c >>> 0).toString(36).toUpperCase().padStart(7, "0");
}

async function pipe(b: Uint8Array, by: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([b as BlobPart]).stream().pipeThrough(by as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

/** Letters per code, about 69 squares a side. Bigger codes hold more but iPhones, which have no built-in reader, miss them more. */
const PER_CODE = 440;

export async function toCodes(p: Parcel): Promise<string[]> {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  // First byte: 1 = squeezed, 0 = not (iPadOS before 16.4 can't).
  const body = typeof CompressionStream === "undefined" ? raw : await pipe(raw, new CompressionStream("deflate-raw"));
  const all = new Uint8Array(body.length + 1);
  all[0] = body === raw ? 0 : 1;
  all.set(body, 1);
  const text = toBase45(all), sum = crc32(all), n = Math.ceil(text.length / PER_CODE);
  return Array.from({ length: n }, (_, i) => `SCT1/${sum}/${i + 1}/${n}/${text.slice(i * PER_CODE, (i + 1) * PER_CODE)}`);
}

/** Collects pieces in any order. */
export class Catcher {
  private got = new Map<string, (string | undefined)[]>();
  private done = new Set<string>();
  /** null: not one of ours, or already finished. */
  async add(code: string): Promise<{ have: number; of: number; parcel?: Parcel } | null> {
    const m = code.match(/^SCT1\/([0-9A-Z]{7})\/(\d+)\/(\d+)\/(.*)$/);
    if (!m) return null;
    const [, sum, i, n, part] = m as unknown as [string, string, string, string, string];
    if (this.done.has(sum) || Number(n) > 500 || Number(i) < 1 || Number(i) > Number(n)) return null;
    const parts = this.got.get(sum) ?? Array<string | undefined>(Number(n)).fill(undefined);
    if (parts.length !== Number(n)) return null;
    parts[Number(i) - 1] = part;
    this.got.set(sum, parts);
    const have = parts.filter((x) => x !== undefined).length;
    if (have < parts.length) return { have, of: parts.length };
    this.got.delete(sum);
    const all = fromBase45(parts.join(""));
    if (crc32(all) !== sum) throw new Error("That code didn't read cleanly. Hold it steady and try again.");
    if (all[0] === 1 && typeof DecompressionStream === "undefined") throw new Error("This device is too old to read these codes. Update it, or use another phone.");
    const raw = all[0] === 1 ? await pipe(all.slice(1), new DecompressionStream("deflate-raw")) : all.slice(1);
    this.done.add(sum);
    return { have, of: parts.length, parcel: JSON.parse(new TextDecoder().decode(raw)) as Parcel };
  }
  /** Lets the same code be read again. */
  forget() { this.done.clear(); }
}

/** SVG path and width in squares, with the white border a scanner needs. */
export function codePath(text: string, level: "L" | "M" = "M"): { d: string; size: number } {
  const qr = qrcode(0, level);
  qr.addData(text, /^[0-9A-Z $%*+\-./:]*$/.test(text) ? "Alphanumeric" : "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { d, size: n + 8 };
}
