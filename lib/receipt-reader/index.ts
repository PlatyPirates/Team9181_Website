"use client";
// Reads receipts into text on the member's own device. Nothing is sent to an outside service.
// The first receipt on a device downloads the reader (about 16 MB) from our own site; the browser keeps it.
import { fileType } from "@/lib/receipt-photo";
import { parseReceipt } from "@/lib/receipt-parse";
import type { ReceiptFields } from "@/lib/receipts";

/** A problem the member can do something about. Its message is shown as is. */
class ReadError extends Error {}

const MAX_EDGE = 4000;
const MAX_PAGES = 4;
const IDLE_MS = 60_000;

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let last = 0;
const waiting = new Map<number, { ok: (lines: string[]) => void; fail: (e: Error) => void }>();

function stop(problem?: string) {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.fail(new Error(problem ?? "stopped"));
  waiting.clear();
}

function readBitmap(photo: ImageBitmap): Promise<string[]> {
  clearTimeout(idle);
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onerror = (e) => stop(e.message || "worker failed");
    worker.onmessage = (e: MessageEvent<{ id: number; lines?: string[]; error?: string }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.lines) w?.ok(e.data.lines); else w?.fail(new Error(e.data.error));
      if (!waiting.size) idle = setTimeout(stop, IDLE_MS); // give the memory back
    };
  }
  const id = ++last;
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    worker!.postMessage({ id, photo }, [photo]);
  });
}

async function readPdf(file: Blob): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise.catch(() => { throw new ReadError("This PDF can't be opened. It may be locked with a password."); });
    const lines: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      // Most emailed receipts hold real text: use it as it is, in the order it's laid out.
      const words = (await page.getTextContent()).items.flatMap((t) => {
        if (!("str" in t) || !t.str.trim()) return [];
        const x = t.transform[4], y = -t.transform[5], h = t.height || 8;
        return [{ text: t.str.trim(), score: 1, x0: x, x1: x + t.width, y0: y - h, y1: y }];
      });
      if (words.reduce((s, w) => s + w.text.length, 0) >= 40) {
        const { toLines } = await import("./ocr");
        lines.push(...toLines(words));
        continue;
      }
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, 2400 / Math.max(size.width, size.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      lines.push(...await readBitmap(await createImageBitmap(canvas)));
    }
    return lines;
  } finally {
    void task.destroy();
  }
}

async function readImage(file: Blob): Promise<string[]> {
  if (typeof OffscreenCanvas === "undefined") throw new ReadError("This browser is too old to read receipts. The photo itself is fine.");
  const photo = await createImageBitmap(file).catch(() => { throw new ReadError("This browser can't open that photo format, so it wasn't read."); });
  const scale = MAX_EDGE / Math.max(photo.width, photo.height);
  if (scale >= 1) return readBitmap(photo);
  const small = await createImageBitmap(photo, { resizeWidth: Math.round(photo.width * scale), resizeHeight: Math.round(photo.height * scale), resizeQuality: "high" });
  photo.close();
  return readBitmap(small);
}

/** `vendors`: names to look for at the top of the receipt. */
export async function readReceipt(file: File, vendors: string[] = []): Promise<{ fields?: ReceiptFields; error?: string }> {
  try {
    const fields = parseReceipt(await (fileType(file) === "application/pdf" ? readPdf(file) : readImage(file)), vendors);
    if (fields.total == null && !fields.items.length) return { error: "Couldn't find a total or any items. Try a flatter, brighter photo." };
    return { fields };
  } catch (e) {
    if (e instanceof ReadError) return { error: e.message };
    console.error("receipt reading:", e);
    return { error: "Couldn't read this receipt on this device." };
  }
}
