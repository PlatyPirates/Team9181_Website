// Keeps the scouting app (/scout) working with no connection. It only looks after /scout; the rest of the
// website never goes through it. Entries aren't here: they're in the page's own storage.
// Pit Crew and the Calendar app use the same code, through public/crew-sw.js and public/calendar-sw.js.
const { cache: CACHE, page: PAGE, wait: WAIT = 4000 } = self.OFFLINE_APP || { cache: "scout-app", page: "/scout" };
const LIST = `${PAGE}?files`; // which files the saved page needs

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const isFont = (u) => u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
const isFile = (u) => (u.origin === self.location.origin && u.pathname.startsWith("/_next/static/")) || isFont(u);

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  if (e.request.mode === "navigate" && u.origin === self.location.origin && u.pathname === PAGE) e.respondWith(page(e.request));
  else if (isFile(u)) e.respondWith(file(e.request));
});

// The live page if it answers quickly, otherwise the saved one. Arena Wi-Fi can hang without failing.
async function page(req) {
  const saved = await (await caches.open(CACHE)).match(PAGE);
  if (!saved) return fetch(req);
  const slow = new Promise((res) => setTimeout(() => res(null), WAIT));
  const live = fetch(req).then((r) => (r.ok ? r : null), () => null);
  return (await Promise.race([live, slow])) || saved;
}

async function file(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === "opaque") c.put(req.url, r.clone()).catch(() => {});
  return r;
}

self.addEventListener("message", (e) => {
  const reply = (x) => e.ports[0] && e.ports[0].postMessage(x);
  if (e.data.type === "warm") e.waitUntil(warm(e.data.urls, e.data.scripts).then(reply, () => reply({ ok: false })));
  if (e.data.type === "check") e.waitUntil(check().then((ok) => reply({ ok })));
});

async function get(c, url) {
  if (await c.match(url)) return;
  const cross = new URL(url).origin !== self.location.origin;
  const r = await fetch(url, cross && url.includes("googleapis") ? { mode: "no-cors" } : {});
  if (!r.ok && r.type !== "opaque") throw new Error(url);
  await c.put(url, r);
}

// Saves the page and every file it needs, page last, so the saved page is always complete.
async function warm(running, scripts) {
  const c = await caches.open(CACHE);
  const r = await fetch(PAGE, { cache: "no-store" });
  if (!r.ok || r.redirected) return { ok: false };
  const html = await r.clone().text();
  const needs = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g) || [])].map((p) => new URL(p.replace(/&amp;/g, "&"), self.location.origin).href);
  // The website was updated after this page loaded: a script it names isn't one this page has. Keep the complete
  // older copy until the page reloads, because the new version's other files aren't known yet.
  const tags = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1].replace(/&amp;/g, "&"), self.location.origin).href);
  if (tags.some((u) => !scripts.includes(u))) return { ok: await check(), old: true };
  const all = [...new Set([...needs, ...running])];
  for (let i = 0; i < all.length; i += 8) {
    await Promise.all(all.slice(i, i + 8).map((u) => get(c, u).catch((err) => { if (!isFont(new URL(u))) throw err; })));
  }
  await c.put(LIST, new Response(JSON.stringify(all)));
  await c.put(PAGE, r);
  const keep = new Set([...all, new URL(LIST, self.location.origin).href, new URL(PAGE, self.location.origin).href]);
  for (const k of await c.keys()) if (!keep.has(k.url) && !isFont(new URL(k.url))) await c.delete(k);
  return { ok: true };
}

async function check() {
  const c = await caches.open(CACHE);
  const list = await c.match(LIST);
  if (!list || !(await c.match(PAGE))) return false;
  for (const u of await list.json()) if (!isFont(new URL(u)) && !(await c.match(u))) return false;
  return true;
}
