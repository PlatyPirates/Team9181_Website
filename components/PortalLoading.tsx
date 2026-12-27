"use client";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { MASCOT, type LoadingArt } from "@/lib/loading-art";
import { PORTAL_APPS } from "@/lib/portal-apps";

// Sign-in and sign-up pages draw their own background, so they get no loading page.
const PLAIN = /^\/portal\/(login|signup|signout|forgot-password|reset-password|auth|pending)(\/|$)/;

const Art = createContext<LoadingArt>(MASCOT);
/** The picture Leads picked, for every loading page inside. Fetched ahead, so it's ready when it's needed. */
export function LoadingArtProvider({ art, children }: { art: LoadingArt; children: ReactNode }) {
  useEffect(() => {
    if (!art.video) new Image().src = art.src;
  }, [art.src, art.video]);
  return <Art value={art}>{children}</Art>;
}

/** The picture, the words and the bar. Also the preview in Settings. */
export function LoadingFace({ art, title }: { art: LoadingArt; title?: string }) {
  // A file that's gone or that this browser can't play: back to the mascot.
  const [bad, setBad] = useState<string | null>(null);
  const a = bad === art.src ? MASCOT : art;
  const look = { className: `block max-w-full object-contain ${a.sway ? "portal-loading-sway" : ""}`, style: { width: a.px, height: a.px }, onError: () => setBad(art.src) };
  return (
    <>
      {a.video ? <video key={a.src} src={a.src} autoPlay muted loop playsInline aria-hidden {...look} /> : <img key={a.src} src={a.src} alt="" {...look} />}
      <p className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Loading{title ? ` ${title}` : ""}…</p>
      <span aria-hidden className="h-1 w-40 overflow-hidden rounded-full bg-[color:var(--p-hint-bg)]">
        <span className="portal-loading-bar block h-full w-1/3 rounded-full bg-[color:var(--p-accent)]" />
      </span>
    </>
  );
}

/** The loading page: a picture, and which app is opening. `full`: the whole window, before the header is there. */
export default function PortalLoading({ path: to, full = false }: { /** The page being opened, when that isn't the address yet. */ path?: string; full?: boolean }) {
  const here = usePathname();
  const art = useContext(Art);
  const path = (to ?? here).replace(/\/+$/, "");
  if (PLAIN.test(path)) return null;
  const title = path === "/portal/dashboard" ? "My Dashboard" : PORTAL_APPS.find((a) => path === a.href || path.startsWith(`${a.href}/`))?.title;
  return (
    <div role="status" className={`flex flex-col items-center justify-center gap-5 px-6 text-center ${full ? "min-h-dvh" : "min-h-[calc(100dvh-61px)] pb-24"}`}>
      <LoadingFace art={art} title={title} />
    </div>
  );
}
