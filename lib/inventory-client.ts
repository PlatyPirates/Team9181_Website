"use client";
// Browser data layer for Inventory. Pages are thin shells; everything here goes from the
// browser straight to Supabase (RLS + the inv_* functions), so Vercel does no work per
// search, filter, stock change or dashboard load. See "Keeping Vercel CPU low" in the design doc.
import { createClient } from "@/utils/supabase/client";
import type { Catalog, InvPerm } from "@/lib/inventory";

export const sb = () => createClient();

/** Supabase errors from raise exception come back as plain messages; keep only the sentence. */
export function errMsg(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return m.replace(/^.*?ERROR:\s*/, "") || "Something went wrong.";
}

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let q = sb().rpc(fn, args);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw new Error(errMsg(error));
  return data as T;
}

// ---------------------------------------------------------------- catalog (localStorage, by version)
const CAT_KEY = "inv-catalog";
const CAT_CHECKED = "inv-catalog-checked";
const RECHECK_MS = 5 * 60 * 1000;

export function cachedCatalog(): Catalog | null {
  try {
    const raw = localStorage.getItem(CAT_KEY);
    return raw ? (JSON.parse(raw) as Catalog) : null;
  } catch {
    return null;
  }
}

/** Returns the cached catalog, asking Supabase only for a version check (and the lists if they changed). */
export async function loadCatalog(force = false): Promise<Catalog> {
  const have = cachedCatalog();
  const checked = Number(sessionStorage.getItem(CAT_CHECKED) ?? 0);
  if (have && !force && Date.now() - checked < RECHECK_MS) return have;
  const res = await rpc<(Catalog & { same?: boolean }) | null>("inv_catalog", { p_have: force ? null : have?.version ?? null });
  if (!res) throw new Error("You don't have access to Inventory. Ask a Lead to turn it on for you.");
  sessionStorage.setItem(CAT_CHECKED, String(Date.now()));
  if (res.same && have) return have;
  localStorage.setItem(CAT_KEY, JSON.stringify(res));
  return res;
}

/** Call after editing categories or locations so the next read reloads them. */
export function dropCatalog() {
  sessionStorage.removeItem(CAT_CHECKED);
  localStorage.removeItem(CAT_KEY);
}

// ---------------------------------------------------------------- permissions (sessionStorage, 10 min)
const PERM_KEY = "inv-perms";
export async function loadPerms(): Promise<Set<InvPerm>> {
  try {
    const raw = sessionStorage.getItem(PERM_KEY);
    if (raw) {
      const { at, perms } = JSON.parse(raw) as { at: number; perms: InvPerm[] };
      if (Date.now() - at < 10 * 60 * 1000) return new Set(perms);
    }
  } catch { /* ignore */ }
  const perms = (await rpc<InvPerm[]>("inv_my_perms")) ?? [];
  sessionStorage.setItem(PERM_KEY, JSON.stringify({ at: Date.now(), perms }));
  return new Set(perms);
}

// ---------------------------------------------------------------- photos (private bucket, signed URLs)
const urlCache = new Map<string, { url: string; until: number }>();
export const thumbPath = (p: string) => p.replace(/\.jpg$/, "_t.jpg");

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const need = Array.from(new Set(paths.filter((p) => p && !((urlCache.get(p)?.until ?? 0) > now))));
  if (need.length) {
    const { data } = await sb().storage.from("inventory").createSignedUrls(need, 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, until: now + 50 * 60 * 1000 });
  }
  return Object.fromEntries(paths.filter((p) => urlCache.has(p)).map((p) => [p, urlCache.get(p)!.url]));
}

/** Resize in the browser (1600 px + 160 px thumbnail) and upload both. Returns the storage path. */
export async function uploadPhoto(partId: string | null, file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const toJpeg = async (max: number) => {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't read the photo."))), "image/jpeg", 0.82));
  };
  const [big, small] = await Promise.all([toJpeg(1600), toJpeg(160)]);
  const path = `parts/${partId ?? "new"}/${crypto.randomUUID()}.jpg`;
  const bucket = sb().storage.from("inventory");
  const up = await bucket.upload(path, big, { contentType: "image/jpeg" });
  if (up.error) throw new Error(up.error.message);
  await bucket.upload(thumbPath(path), small, { contentType: "image/jpeg" });
  return path;
}

// ---------------------------------------------------------------- CSV (built in the browser)
export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
