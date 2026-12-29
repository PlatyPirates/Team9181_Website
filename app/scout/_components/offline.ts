"use client";
// Asks the service worker (public/scout-sw.js, crew-sw.js for Pit Crew, or calendar-sw.js for the Calendar) to keep a complete copy of this version of the app.
export interface Offline { app: "yes" | "no" | "dev" | "old"; /** The browser promised not to clear it. */ kept: boolean; installed: boolean }

function ask<T>(sw: ServiceWorker, msg: unknown): Promise<T> {
  return new Promise((res, rej) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => rej(new Error("timeout")), 30_000);
    ch.port1.onmessage = (e) => { clearTimeout(t); res(e.data as T); };
    sw.postMessage(msg, [ch.port2]);
  });
}

const SCOUT = {
  sw: "/scout-sw.js", scope: "/scout",
  // The camera reader only loads when it's needed, so load it now while there's a connection.
  extra: (): Promise<unknown> => Promise.all([import("@zxing/browser"), import("@zxing/library")]),
};
export async function warm(app: { sw: string; scope: string; extra?: () => Promise<unknown> } = SCOUT): Promise<Offline> {
  const kept = await (async () => (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false)().catch(() => false);
  const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  const base = { kept, installed };
  if (process.env.NODE_ENV !== "production") return { ...base, app: "dev" };
  if (!("serviceWorker" in navigator)) return { ...base, app: "no" };
  try {
    await navigator.serviceWorker.register(app.sw, { scope: app.scope, updateViaCache: "none" });
    const sw = (await navigator.serviceWorker.ready).active!;
    if (navigator.onLine) {
      await app.extra?.().catch(() => {});
      const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.includes("/_next/static/") || /\/\/fonts\.(googleapis|gstatic)\.com\//.test(u));
      const scripts = Array.from(document.scripts, (x) => x.src).filter(Boolean);
      const r = await ask<{ ok: boolean; old?: boolean }>(sw, { type: "warm", urls, scripts }).catch(() => ({ ok: false, old: false }));
      if (r.old) return { ...base, app: "old" };
      if (r.ok) return { ...base, app: "yes" };
    }
    const r = await ask<{ ok: boolean }>(sw, { type: "check" });
    return { ...base, app: r.ok ? "yes" : "no" };
  } catch { return { ...base, app: "no" }; }
}
