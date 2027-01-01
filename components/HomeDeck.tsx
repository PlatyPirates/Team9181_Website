"use client";
// The portal home and My Dashboard, side by side: the dashboard sits to the left of the apps. Swipe on a touch screen, scroll
// sideways on a computer (two fingers on a trackpad, Shift and the mouse wheel, or a wheel that tilts), or click the edge of the page. Going from the apps to the dashboard and back changes the address without asking the server for a page.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import PortalSidebar, { useSidebarDeck } from "./PortalSidebar";

export type DeckPage = "apps" | "dash";
const DASH = "/portal/dashboard", APPS = "/portal";

const Loading = () => <p role="status" className="px-6 py-16 text-center text-sm text-[color:var(--p-text-muted)]">Opening your dashboard…</p>;
const Dashboard = dynamic(() => import("@/app/portal/dashboard/_components/Dashboard"), { ssr: false, loading: Loading });

// Swipes that start here belong to something else: Android's and iPhone's own "back" at the screen edge, fields, and anything that moves sideways itself.
const EDGE_PX = 24;
// Android holds a page still once a finger sets off sideways. iPhone (every browser there) scrolls it as well and takes the finger away from the swipe, so there we hold it ourselves.
const isIPhone = () => CSS.supports("-webkit-touch-callout", "none");
// Scrolling sideways: how far fingers on a trackpad go before the page turns, and the size of one step that can only be a mouse wheel's click.
const TURN_PX = 80, CLICK_PX = 40;
const NOT_MINE = "[data-noswipe],input,select,textarea,[role=slider],[contenteditable=true]";

function movesSideways(from: Element | null, stop: Element): boolean {
  for (let e = from; e && e !== stop; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

/** `locked`: the required profile isn't filled in, so the dashboard waits like the apps do. `children` are the apps. Both pages are kept once they're here, so going back and forth loads nothing. `me`: whose dashboard. */
export default function HomeDeck({ start, me, locked = false, children }: { start: DeckPage; me: string; locked?: boolean; children: ReactNode }) {
  const path = usePathname().replace(/\/+$/, "");
  const here: DeckPage = path === DASH ? "dash" : "apps";
  const [page, setPage] = useState<DeckPage>(start);
  const [seen, setSeen] = useState(start === "dash");
  // While arranging widgets or with a window open, a sideways drag must not leave the page.
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null), dash = useRef<HTMLDivElement>(null), apps = useRef<HTMLDivElement>(null);
  const moving = useRef(false);
  // How far down each page was when it was left. Both share the window's scrolling, so it has to be put back by hand.
  const left = useRef<Record<DeckPage, number>>({ apps: 0, dash: 0 });

  // The browser's Back and Forward buttons, and links to either page.
  const [lastHere, setLastHere] = useState(here);
  if (here !== lastHere) {
    setLastHere(here);
    if (here !== page) { setPage(here); if (here === "dash") setSeen(true); }
  }

  // The app panel belongs to the dashboard. At rest the portal's layout shows it; while the pages slide, a copy moves with the dashboard.
  const { onDash, setOnDash, setHeld } = useSidebarDeck();
  useLayoutEffect(() => { setOnDash(page === "dash"); }, [page, setOnDash]);
  useLayoutEffect(() => { setHeld(busy && page === "dash"); }, [busy, page, setHeld]);
  useLayoutEffect(() => () => { setOnDash(null); setHeld(false); }, [setOnDash, setHeld]);

  const pane = (p: DeckPage) => (p === "dash" ? dash.current : apps.current);

  /** Puts the page we're heading to beside this one, scrolled to where it was left. */
  const lineUp = useCallback((to: DeckPage) => {
    const el = pane(to), from = pane(to === "dash" ? "apps" : "dash"), b = box.current;
    if (!el || !from || !b) return;
    moving.current = true;
    // Before anything is measured: the panel moves from beside the pages into the dashboard, which looks the same.
    flushSync(() => { setOnDash(false); if (to === "dash") setSeen(true); });
    b.style.overflowX = "clip";
    Object.assign(el.style, { position: "absolute", height: "auto", overflow: "visible", visibility: "visible", transition: "none" });
    // It may have become shorter since, for example after the window was resized.
    const most = document.documentElement.scrollHeight - b.offsetHeight + Math.max(el.offsetHeight, parseFloat(getComputedStyle(b).minHeight) || 0) - window.innerHeight;
    left.current[to] = Math.max(0, Math.min(left.current[to], most));
    el.style.top = `${window.scrollY - left.current[to]}px`;
    from.style.transition = "none";
  }, [setOnDash]);
  const place = useCallback((to: DeckPage, dx: number) => {
    const el = pane(to), from = pane(to === "dash" ? "apps" : "dash"), w = box.current?.clientWidth ?? 0;
    if (el) el.style.transform = `translate3d(${dx + (to === "dash" ? -w : w)}px,0,0)`;
    if (from) from.style.transform = `translate3d(${dx}px,0,0)`;
  }, []);
  const finish = useCallback((to: DeckPage, go: boolean) => {
    const w = box.current?.clientWidth ?? 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const done = () => {
      for (const e of [dash.current, apps.current]) e?.removeAttribute("style");
      if (box.current) box.current.style.overflowX = "";
      moving.current = false;
      if (!go) { setOnDash(to === "apps"); return; }
      left.current[to === "dash" ? "apps" : "dash"] = window.scrollY;
      // First, so the browser's Back returns to the right place on the page we're leaving.
      window.history.pushState(null, "", to === "dash" ? DASH : APPS);
      // The new page has to be in place before scrolling to where it was left.
      flushSync(() => setPage(to));
      window.scrollTo({ top: left.current[to], behavior: "instant" });
    };
    if (still) { done(); return; }
    for (const e of [dash.current, apps.current]) if (e) e.style.transition = "transform 260ms cubic-bezier(.22,.8,.3,1)";
    place(to, go ? (to === "dash" ? w : -w) : 0);
    setTimeout(done, 270);
  }, [place, setOnDash]);

  const turn = useCallback((to: DeckPage) => {
    if (moving.current || to === page) return;
    lineUp(to);
    place(to, 0);
    // Two frames, so the starting place is painted before it moves.
    requestAnimationFrame(() => requestAnimationFrame(() => finish(to, true)));
  }, [finish, lineUp, page, place]);

  // ---------------------------------------------------------------- swiping
  const swipe = useRef<{ id: number; x: number; y: number; on: boolean; held: boolean; scrolled: number | null; to: DeckPage; dx: number; at: number; v: number } | null>(null);
  const eatClick = useRef(0);
  const down = (e: RPointerEvent) => {
    const t = e.target as Element, b = box.current;
    if (e.pointerType !== "touch" || !e.isPrimary || busy || moving.current || !b?.contains(t)) return;
    if (e.clientX < EDGE_PX || e.clientX > window.innerWidth - EDGE_PX || t.closest(NOT_MINE) || movesSideways(t, b)) return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false, held: false, scrolled: null, to: page === "apps" ? "dash" : "apps", dx: 0, at: e.timeStamp, v: 0 };
  };
  const move = (e: RPointerEvent) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id || s.scrolled !== null) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, dir = s.to === "dash" ? 1 : -1;
    if (!s.on) {
      if (Math.abs(dy) > 10 || Math.abs(dx) > 10) {
        // Holding a snowball on the home page also moves a finger sideways.
        const grab = !!box.current?.querySelector("[data-grab=held]");
        // A held page can't scroll by itself any more, so a finger that turned up or down after all scrolls it below.
        if (s.held && !grab && Math.abs(dy) > Math.abs(dx)) { s.scrolled = e.clientY; return; }
        if (dx * dir < 10 || (!s.held && Math.abs(dx) < Math.abs(dy) * (isIPhone() ? 1 : 1.3)) || grab) { swipe.current = null; return; }
        s.on = true;
        lineUp(s.to);
        try { box.current?.setPointerCapture(e.pointerId); } catch { /* the finger already lifted */ }
      } else return;
    }
    const gap = Math.max(1, e.timeStamp - s.at), to = Math.max(0, dx * dir) * dir;
    s.v = 0.6 * ((to - s.dx) / gap) * dir + 0.4 * s.v; s.dx = to; s.at = e.timeStamp;
    place(s.to, to);
  };
  const up = (e: RPointerEvent) => {
    const s = swipe.current;
    if (!s || e.pointerId !== s.id) return;
    swipe.current = null;
    if (!s.on) return;
    eatClick.current = Date.now() + 350;
    const far = Math.abs(s.dx) / (box.current?.clientWidth || 1);
    finish(s.to, e.type === "pointerup" && (far > 0.33 || (s.v > 0.35 && far > 0.05)));
  };

  // ---------------------------------------------------------------- scrolling sideways
  const wheel = useRef({ x: 0, at: 0, used: 0 });
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const t = e.target as Element | null, w = wheel.current;
      if (!t?.closest || e.ctrlKey || e.defaultPrevented || busy) return; // Ctrl and the wheel, or a pinch, zooms
      const unit = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 400 : 1;
      // Some browsers leave turning Shift and the wheel sideways to the page.
      const flip = e.shiftKey && !e.deltaX, dx = (flip ? e.deltaY : e.deltaX) * unit, dy = flip ? 0 : e.deltaY * unit;
      if (e.timeStamp - w.at > 250) { w.x = 0; w.used = 0; }
      w.at = e.timeStamp;
      // Scrolling up or down, even at a slant, starts the count again.
      if (Math.abs(dx) <= Math.abs(dy) * 1.5) { w.x = 0; return; }
      if (t.closest(`dialog,[role=dialog],${NOT_MINE}`) || movesSideways(t, document.body) || box.current?.querySelector("[data-grab=held]")) { w.x = 0; return; }
      if (e.cancelable) e.preventDefault(); // or the browser may take it as its own Back or Forward
      if (moving.current) return;
      // A trackpad keeps going for a while after the fingers lift. Only the other way counts as a new scroll.
      if (w.used) { if (Math.sign(dx) === w.used) return; w.used = 0; w.x = 0; }
      if (Math.sign(dx) !== Math.sign(w.x)) w.x = 0;
      w.x += dx;
      // To the left is the dashboard, to the right are the apps.
      const to: DeckPage = dx < 0 ? "dash" : "apps";
      if (to === page || (Math.abs(w.x) < TURN_PX && Math.abs(dx) < CLICK_PX)) return;
      w.used = Math.sign(dx);
      turn(to);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [busy, page, turn]);
  // Here a sideways scroll never means the browser's Back or Forward.
  useEffect(() => {
    const s = document.documentElement.style, was = s.overscrollBehaviorX;
    s.overscrollBehaviorX = "none";
    return () => { s.overscrollBehaviorX = was; };
  }, []);

  // iPhone: holds the page still from the first bit of a sideways swipe. Later is too late, a page that has begun to scroll can't be stopped.
  useEffect(() => {
    const el = box.current;
    if (!el || !isIPhone()) return;
    const hold = (e: TouchEvent) => {
      const s = swipe.current, t = e.touches[0];
      if (!s || !e.cancelable || e.touches.length !== 1) return;
      if (!s.on && !s.held) {
        const dx = t.clientX - s.x, dy = t.clientY - s.y;
        if (Math.hypot(dx, dy) < 3 || Math.abs(dx) <= Math.abs(dy) || (dx > 0) !== (s.to === "dash")) return;
        s.held = true;
      }
      e.preventDefault();
      if (s.scrolled !== null) { window.scrollBy({ top: s.scrolled - t.clientY, behavior: "instant" }); s.scrolled = t.clientY; }
    };
    el.addEventListener("touchmove", hold, { passive: false });
    return () => el.removeEventListener("touchmove", hold);
  }, []);

  // Lets a link elsewhere on the page (like "All apps") slide too, and fetches the dashboard's code before the first swipe.
  useEffect(() => {
    const t = setTimeout(() => { import("@/app/portal/dashboard/_components/Dashboard").catch(() => {}); }, 2500);
    return () => clearTimeout(t);
  }, []);

  const hidden = "invisible absolute inset-x-0 top-0 h-0 overflow-clip";
  return (
    <>
      <div ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClickCapture={(e) => { if (Date.now() < eatClick.current) { e.preventDefault(); e.stopPropagation(); } }}
        className="relative min-h-[calc(100dvh-61px)] touch-pan-y touch-pinch-zoom [overflow-anchor:none]">
        <div ref={dash} inert={page !== "dash"} className={page === "dash" ? "" : hidden}>
          {seen && locked ? <p className="mx-auto max-w-md px-6 py-16 text-center text-[color:var(--p-text)]"><b className="block font-display text-xl">Finish your profile first</b>Your dashboard opens once the required parts are filled in. <Link href="/portal/profile?setup=1">Go to Profile</Link></p>
            : seen && (
              <div className="flex">
                {!onDash && <PortalSidebar sliding />}
                <div className="min-w-0 flex-1"><Dashboard me={me} shown={page === "dash"} onBusy={setBusy} /></div>
              </div>
            )}
        </div>
        <div ref={apps} inert={page !== "apps"} className={page === "apps" ? "" : hidden}>
          {children}
        </div>
      </div>

      {/* The edge of the page to click: left from the apps, right from the dashboard. */}
      {!busy && <button type="button" onClick={() => turn(page === "apps" ? "dash" : "apps")} title="Click, or scroll sideways"
        className={`group fixed bottom-0 top-[61px] z-20 hidden w-6 cursor-pointer items-center md:flex xl:w-10 ${page === "apps" ? "left-0 justify-start" : "right-0 justify-end"}`}>
        <span className={`flex h-44 w-6 flex-col items-center justify-center gap-2 border border-[color:var(--p-accent-strong)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)] shadow-[0_6px_18px_rgba(0,0,0,0.25)] transition-[width] group-hover:w-8 motion-reduce:transition-none ${page === "apps" ? "rounded-r-xl border-l-0" : "rounded-l-xl border-r-0"}`}>
          <Arrow left={page === "apps"} />
          <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] [writing-mode:vertical-rl]">{page === "apps" ? "My Dashboard" : "Apps"}</span>
        </span>
      </button>}
      {!busy && (
        <nav aria-label="Dashboard and apps" className="fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit gap-1 rounded-full border border-[color:var(--p-accent-strong)] bg-[color:var(--p-cta-bg)] p-1 shadow-[0_6px_18px_rgba(0,0,0,0.3)] md:hidden">
          {([["dash", "Dashboard"], ["apps", "Apps"]] as const).map(([k, label]) => (
            <button key={k} type="button" aria-current={page === k ? "page" : undefined} onClick={() => turn(k)}
              className={`rounded-full px-4 py-2 font-mono text-[0.7rem] uppercase tracking-[0.1em] ${page === k ? "bg-[color:var(--p-cta-text)] font-bold text-[color:var(--p-cta-bg)]" : "text-[color:var(--p-cta-text)]"}`}>{label}</button>
          ))}
        </nav>
      )}
    </>
  );
}

function Arrow({ left }: { left: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={`size-4 shrink-0 ${left ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
  );
}
