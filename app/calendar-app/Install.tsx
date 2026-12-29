"use client";
import { useEffect, useState, useSyncExternalStore } from "react";

interface Offer extends Event { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> }
const SEEN = "calendar-app-install", PORTAL_SEEN = "calendar-app-nudge";
// Android and computers: the browser says when it can install, often before the page is drawn, so this listens from the start.
let offer: Offer | null = null;
const calls = new Set<() => void>();
const tell = () => calls.forEach((f) => f());
const watch = (f: () => void) => { calls.add(f); return () => { calls.delete(f); }; };
const seen = (key: string) => { try { return Boolean(localStorage.getItem(key)); } catch { return false; } };
const see = (key: string, yes = true) => { try { if (yes) localStorage.setItem(key, "1"); else localStorage.removeItem(key); } catch { /* private window */ } tell(); };
const inApp = () => window.matchMedia("(display-mode: standalone)").matches;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    if (!window.location.pathname.startsWith("/calendar-app")) return;
    e.preventDefault();
    offer = e as Offer;
    tell();
  });
  window.addEventListener("appinstalled", () => { offer = null; see(SEEN); see(PORTAL_SEEN); });
}

const useOffer = () => useSyncExternalStore(watch, () => offer, () => null);
export const useCanInstall = () => useSyncExternalStore(watch, () => !inApp(), () => false);
/** The browser's own install question, or the steps where it has none (iPhones). */
export function askInstall() {
  if (!offer) return see(SEEN, false);
  const o = offer;
  offer = null; // it can be asked once; the browser offers again if they say no
  void o.prompt().then(({ outcome }) => { if (outcome === "accepted") see(SEEN); else tell(); }).catch(tell);
}

/** Suggests installing. Not shown in the installed app. */
export function Install() {
  const [apple] = useState(() => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
  const can = useOffer();
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 text-sm leading-snug text-[color:var(--p-text)] [@media(display-mode:standalone)]:hidden">
      <p className="mb-0! min-w-0 flex-1">
        <b className="block">Install the Calendar app</b> {can ? "Its own icon, full screen, and it opens with no connection." : apple ? "In Safari, tap Share, then Add to Home Screen." : "Open the browser's menu, then Install app or Add to Home screen."}
      </p>
      {can && <button type="button" onClick={askInstall} className="min-h-10 shrink-0 rounded-xl bg-[color:var(--p-cta-bg)] px-4 font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)]">Install</button>}
    </div>
  );
}

const strip = "flex shrink-0 items-center gap-2 bg-[color:var(--p-hint-bg)] py-2 pl-4 pr-1 [@media(display-mode:standalone)]:hidden";
const Close = ({ onClick }: { onClick: () => void }) => <button type="button" aria-label="Close" className="grid size-10 shrink-0 place-items-center text-2xl leading-none text-[color:var(--p-text-muted)]" onClick={onClick}>×</button>;

/** The same, above the views until it's closed. The menu brings it back. */
export function InstallStrip() {
  const on = useSyncExternalStore(watch, () => !seen(SEEN), () => false);
  // Coming from the portal's "Get the app" shows it again.
  useEffect(() => { if (new URLSearchParams(window.location.search).has("install")) see(SEEN, false); }, []);
  return on ? <div className={`${strip} border-t border-[color:var(--p-hint-border)]`}><Install /><Close onClick={() => see(SEEN)} /></div> : null;
}

/** On the portal's Calendar page, until it's closed. */
export function InstallNudge() {
  const on = useSyncExternalStore(watch, () => !seen(PORTAL_SEEN) && !inApp(), () => false);
  return on ? (
    <div className={`${strip} mt-3 rounded-xl border border-[color:var(--p-hint-border)] text-sm`}>
      <p className="mb-0! min-w-0 flex-1"><b>The Calendar is also an app.</b> Its own icon, full screen, and it opens with no connection.</p>
      <a href="/calendar-app?install" className="shrink-0 px-2 font-semibold text-[color:var(--p-accent)] underline underline-offset-2">Get the app</a>
      <Close onClick={() => see(PORTAL_SEEN)} />
    </div>
  ) : null;
}
