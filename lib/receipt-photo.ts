"use client";
// Shrinks receipt photos in the browser before they're uploaded. The full-size photo is never sent.
import { createClient } from "@/utils/supabase/client";

const DEFAULT_KB = 400;
let limitKb: Promise<number> | null = null;

/** Purchases > Settings > "Shrink receipt photos to". */
function maxKb(): Promise<number> {
  limitKb ??= Promise.resolve(createClient().from("pur_settings").select("receipt_max_kb").maybeSingle())
    .then(({ data }) => Number(data?.receipt_max_kb) || DEFAULT_KB, () => DEFAULT_KB);
  return limitKb;
}

const MAX_PIXELS = 3_200_000; // about 1550 x 2060
const MAX_EDGE = 4000;        // long till receipts keep their width
const MIN_WIDTH = 600;        // below this, small print gets hard to read

/** Phones often leave the type empty for HEIC, and storage checks it. */
export function fileType(f: File): string {
  if (f.type) return f.type;
  return /\.hei[cf]$/i.test(f.name) ? "image/heic" : /\.pdf$/i.test(f.name) ? "application/pdf" : "application/octet-stream";
}

/**
 * A JPEG at or under the size limit. PDFs, small photos and photos this browser can't open
 * (HEIC outside Safari) come back unchanged. Location and other photo details are dropped.
 */
export async function shrinkPhoto(file: File, targetKb?: number): Promise<File> {
  if (!fileType(file).startsWith("image/")) return file;
  const limit = (targetKb ?? (await maxKb())) * 1024;
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return file;
  try {
    let scale = Math.min(1, Math.sqrt(MAX_PIXELS / (img.width * img.height)), MAX_EDGE / Math.max(img.width, img.height));
    let best: Blob | null = null;
    for (;;) {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext("2d");
      if (!g) return file;
      g.fillStyle = "#fff"; // see-through screenshots would turn black
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.82, 0.72, 0.62, 0.52]) {
        const b = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", q));
        if (b && (!best || b.size < best.size)) best = b;
        if (best && best.size <= limit) break;
      }
      if (!best || best.size <= limit || Math.min(c.width, c.height) * 0.8 < MIN_WIDTH) break;
      scale *= 0.8;
    }
    if (!best) return file;
    // A small JPEG that was fine already: keep it instead of squeezing it again.
    if (file.type === "image/jpeg" && file.size <= limit && best.size >= file.size) return file;
    return new File([best], `${file.name.replace(/\.[^.]+$/, "") || "receipt"}.jpg`, { type: "image/jpeg" });
  } finally {
    img.close();
  }
}
