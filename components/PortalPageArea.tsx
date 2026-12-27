"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import PortalLoading from "./PortalLoading";

/** "/portal/finances/budget" is in the app "finances". The home page is "". */
const appOf = (path: string) => path.split("/")[2] ?? "";
const WAIT_MS = 120; // a page that opens faster than this shows nothing extra

/**
 * The page part of the portal, right of the app list. As soon as a link to another app is clicked, a loading
 * page takes the page's place until the real one is here. Inside an app the page stays, with a thin bar across the top.
 * It doesn't ask the server anything, so it shows at once on a slow connection too.
 */
export default function PortalPageArea({ className, children }: { className?: string; children: ReactNode }) {
  const path = usePathname();
  const here = `${path}?${useSearchParams()}`;
  const [to, setTo] = useState<string | null>(null);
  // The address changes when the new page is on screen.
  const [lastHere, setLastHere] = useState(here);
  if (here !== lastHere) { setLastHere(here); setTo(null); }

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const click = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      // data-asks marks a link that may ask first and stay on the page.
      if (!a?.href || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.dataset.asks) return;
      const url = new URL(a.href, location.href);
      // Other sites, files and exports, and links within this page don't open a portal page.
      if (url.origin !== location.origin || !/^\/portal(\/|$)/.test(url.pathname) || /\/(export|signout)(\/|$)/.test(url.pathname)) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      const from = location.href;
      clearTimeout(t);
      t = setTimeout(() => { if (location.href === from) setTo(url.pathname); }, WAIT_MS);
    };
    document.addEventListener("click", click);
    return () => { clearTimeout(t); document.removeEventListener("click", click); };
  }, []);

  // Bring the page back if the new one never opened.
  useEffect(() => {
    if (to === null) return;
    const t = setTimeout(() => setTo(null), 15_000);
    return () => clearTimeout(t);
  }, [to]);

  const leaving = to !== null && appOf(to) !== appOf(path);
  return (
    <div className={className}>
      {to !== null && !leaving && (
        <div role="progressbar" aria-label="Loading page" className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]">
          <div className="click-progress h-full bg-[color:var(--p-accent)]" />
        </div>
      )}
      {leaving && <PortalLoading path={to} />}
      <div className={leaving ? "hidden" : undefined}>{children}</div>
    </div>
  );
}
