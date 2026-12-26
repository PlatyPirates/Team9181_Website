import "server-only";
import { inflateRawSync } from "node:zlib";

// The words inside a file, for search: Sheets, Excel, Word, PowerPoint, PDF and plain text.

const MAX = 50_000;
export const tidyText = (s: string) => s.replace(/^\uFEFF/, "").replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*\n\s*/g, "\n\n").trim();

/** The files inside a .zip whose names match. An .xlsx is a zip. */
function unzip(b: Buffer, want: RegExp): Map<string, string> {
  const out = new Map<string, string>();
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return out;
  let at = b.readUInt32LE(end + 16);
  for (let i = b.readUInt16LE(end + 10); i > 0 && at + 46 <= b.length && b.readUInt32LE(at) === 0x02014b50; i--) {
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), full = b.readUInt32LE(at + 24), nameLen = b.readUInt16LE(at + 28), head = b.readUInt32LE(at + 42), name = b.toString("utf8", at + 46, at + 46 + nameLen);
    if (want.test(name) && full < 12_000_000) {
      const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size);
      out.set(name, (how === 8 ? inflateRawSync(raw, { maxOutputLength: 12_000_000 }) : raw).toString("utf8"));
    }
    at += 46 + nameLen + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

const plain = (x: string) => x.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Every tab of a Sheet as text, a line per row. Google's own text export has only the first tab. */
export function sheetText(b: Buffer, max = 50_000): string {
  const files = unzip(b, /^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml)$/);
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plain(m[1]!));
  const names = [...(files.get("xl/workbook.xml") ?? "").matchAll(/<sheet [^>]*?name="([^"]*)"/g)].map((m) => plain(m[1]!));
  let out = "";
  for (let s = 1; files.has(`xl/worksheets/sheet${s}.xml`) && out.length < max; s++) {
    out += `${names[s - 1] ?? `Sheet ${s}`}\n`;
    for (const r of files.get(`xl/worksheets/sheet${s}.xml`)!.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [...r[1]!.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)].map((c) => {
        const v = /<v>([\s\S]*?)<\/v>/.exec(c[2]!)?.[1];
        return /t="s"/.test(c[1]!) ? shared[Number(v)] ?? "" : v !== undefined ? plain(v) : plain(/<is>([\s\S]*?)<\/is>/.exec(c[2]!)?.[1] ?? "");
      }).filter((c) => c.trim());
      if (cells.length) out += `${cells.join(" | ")}\n`;
      if (out.length >= max) break;
    }
  }
  return out.slice(0, max);
}

/** A Word file's paragraphs, then its footnotes. Text someone deleted with Track Changes is left out. */
function wordText(b: Buffer): string {
  const files = unzip(b, /^word\/(document|footnotes)\.xml$/);
  return ["word/document.xml", "word/footnotes.xml"].map((n) => (files.get(n) ?? "").split("</w:p>")
    .map((p) => [...p.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)].map((m) => (m[2] ? " " : plain(m[1]!))).join("")).join("\n")).join("\n");
}

function slidesText(b: Buffer): string {
  const files = unzip(b, /^ppt\/slides\/slide\d+\.xml$/), n = (s: string) => Number(/(\d+)\.xml$/.exec(s)![1]);
  return [...files.keys()].sort((x, y) => n(x) - n(y)).map((k) => files.get(k)!.split("</a:p>").map((p) => [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => plain(m[1]!)).join("")).filter(Boolean).join("\n")).join("\n\n");
}

/** The first pages of a PDF, until there's enough text or time runs out. A scan has no text, so it gives "". */
async function pdfText(b: Buffer, ms = 8_000): Promise<string> {
  // The worker is loaded here by hand: on a server there's no address for PDF.js to load it from.
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.mjs")]);
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(b), disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const until = Date.now() + ms;
  let out = "";
  try {
    const doc = await task.promise;
    for (let i = 1; i <= Math.min(doc.numPages, 200) && out.length < MAX && Date.now() < until; i++) {
      const page = await doc.getPage(i);
      for (const it of (await page.getTextContent()).items) if ("str" in it) out += it.str + (it.hasEOL ? "\n" : "");
      out += "\n\n";
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return out;
}

export async function fileText(b: Buffer, mime: string, name: string): Promise<string> {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const text = mime === "application/pdf" || ext === "pdf" ? await pdfText(b) : ext === "docx" ? wordText(b) : ext === "pptx" ? slidesText(b) : ext === "xlsx" ? sheetText(b) : b.toString("utf8", 0, 400_000);
  return tidyText(text).slice(0, MAX);
}
