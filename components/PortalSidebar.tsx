"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTucked } from "./useTucked";
import PortalIcon, { type IconName } from "./PortalIcon";
import { SIDEBAR_COOKIE, type SidebarState } from "@/lib/portal-sidebar";

export interface SidebarApp {
  key: string;
  title: string;
  href: string;
  icon: IconName;
  color: string;
  soon?: boolean;
  /** Profile isn't finished yet; the link goes to Profile instead. */
  locked?: boolean;
}

const HOME = "/portal", DASH = "/portal/dashboard";
// Pages that aren't inside an app: no side panel there.
const NO_PANEL = new Set([HOME, "/portal/pending"]);

interface Panel {
  apps: SidebarApp[];
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  /** Between the portal home and My Dashboard, HomeDeck says which one is on screen. Null: go by the address. */
  onDash: boolean | null;
  setOnDash: (v: boolean | null) => void;
  /** Widgets are being arranged: the panel stays in view, but nothing in it can be clicked. */
  held: boolean;
  setHeld: (v: boolean) => void;
}
const PanelContext = createContext<Panel | null>(null);
const usePanel = () => {
  const p = useContext(PanelContext);
  if (!p) throw new Error("PortalSidebar needs a SidebarProvider around it");
  return p;
};
/** For HomeDeck, which moves the panel together with My Dashboard. */
export const useSidebarDeck = () => {
  const { onDash, setOnDash, setHeld } = usePanel();
  return { onDash, setOnDash, setHeld };
};

/** Around the panel and the page, so both know if the panel is open. */
export function SidebarProvider({ apps, initial, children }: { apps: SidebarApp[]; initial: SidebarState; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(initial === "collapsed");
  const [onDash, setOnDash] = useState<boolean | null>(null);
  const [held, setHeld] = useState(false);
  const value = useMemo(() => ({ apps, collapsed, setCollapsed, onDash, setOnDash, held, setHeld }), [apps, collapsed, onDash, held]);
  return <PanelContext value={value}>{children}</PanelContext>;
}

/** The app you're in. */
const HERE = "bg-[color:var(--p-hint-bg)] shadow-[inset_3px_0_0_var(--p-accent)] text-[color:var(--p-text)]!";

const inApp = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/**
 * App switcher on the left of every portal app page.
 * Wider screens: a panel that collapses to an icon rail; the choice is kept in a cookie
 * so the server renders it the same way next time (no flash). Hovering the rail (or
 * tabbing into it) slides the names out over the page, without moving the page.
 * Phones: hidden behind an "Apps" button and opens as a drawer, always closed to start.
 * My Dashboard has it on computers only: on tablets and phones, swiping goes to the apps.
 * `calendarTabs`, `eventsTabs`, `purchasesTabs`: the Calendar / Team Events / Purchases has its new look, with a bar along the bottom of a phone.
 * `sliding`: the copy that moves with My Dashboard while it slides in or out (HomeDeck).
 */
export default function PortalSidebar({ sliding = false, calendarTabs = false, eventsTabs = false, purchasesTabs = false }: { sliding?: boolean; calendarTabs?: boolean; eventsTabs?: boolean; purchasesTabs?: boolean }) {
  const pathname = usePathname().replace(/\/+$/, "") || "/";
  const { apps, collapsed, setCollapsed, onDash, held } = usePanel();
  const dash = sliding || (pathname === HOME || pathname === DASH ? onDash ?? pathname === DASH : false);
  const [peek, setPeek] = useState(false); // rail only: names are out while hovered / tabbed into
  const [drawer, setDrawer] = useState(false);
  // Tasks, Inventory, Checklists, Competition, Attendance and Settings have their own bar along the bottom of a phone, so there the button is just the icon, above the bar.
  const small = inApp(pathname, "/portal/tasks") || inApp(pathname, "/portal/inventory") || inApp(pathname, "/portal/checklists") || inApp(pathname, "/portal/scouting") || inApp(pathname, "/portal/attendance") || inApp(pathname, "/portal/settings") || (calendarTabs && inApp(pathname, "/portal/calendar")) || (eventsTabs && inApp(pathname, "/portal/events")) || (purchasesTabs && inApp(pathname, "/portal/purchases"));
  const [tucked, setTucked] = useTucked(small);

  // Close the phone drawer after navigating.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setDrawer(false);
  }

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  // Clicking the left edge slides My Dashboard in, which puts the panel under the mouse. That isn't hovering it.
  const slidIn = useRef(0);
  useEffect(() => { if (onDash) slidIn.current = Date.now(); }, [onDash]);

  if (!dash && (NO_PANEL.has(pathname) || pathname === DASH || !pathname.startsWith("/portal/"))) return null;
  const current = apps.find((a) => inApp(pathname, a.href))?.key;

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    setPeek(false); // collapsing shrinks right away; it slides out again on the next hover
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  // Names are showing: pinned open, or slid out over the page.
  const wide = !collapsed || (peek && !held);

  // Names stay in place and only fade, so the icons never move while the panel slides.
  const list = (names: boolean) => {
    const fade = `transition-opacity duration-200 motion-reduce:transition-none ${names ? "opacity-100" : "opacity-0"}`;
    return (
    <ul className="space-y-1">
      {/* Back to the portal home (the grid of app tiles). */}
      <li>
        <Link
          href="/portal"
          className="flex items-center gap-3 rounded-lg p-1.5 text-[color:var(--p-text-muted)]! no-underline transition-colors hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]!"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]">
            <AppsGlyph className="size-4" />
          </span>
          <span className={`min-w-0 flex-1 truncate text-sm font-medium ${fade}`}>All apps</span>
        </Link>
      </li>
      <li className="mb-2 border-b border-[color:var(--p-border)] pb-2">
        <Link
          href={DASH}
          prefetch={false}
          aria-current={dash ? "page" : undefined}
          onClick={(e) => {
            if (!dash || e.metaKey || e.ctrlKey || e.shiftKey) return;
            // Already here: from the team's page, go to your own.
            e.preventDefault();
            if (window.location.hash) window.location.hash = "";
          }}
          className={`flex items-center gap-3 rounded-lg p-1.5 no-underline transition-colors ${dash ? HERE : "text-[color:var(--p-text-muted)]! hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]!"}`}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]">
            <PortalIcon name="dashboard" className="size-[18px]" />
          </span>
          <span className={`min-w-0 flex-1 truncate text-sm ${dash ? "font-bold" : "font-medium"} ${fade}`}>My Dashboard</span>
        </Link>
      </li>
      {apps.map((a) => {
        const on = a.key === current;
        return (
          <li key={a.key}>
            <Link
              href={a.locked ? "/portal/profile?setup=1" : a.href}
              title={a.locked ? `${a.title}: finish your profile to unlock` : undefined}
              aria-current={on ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg p-1.5 no-underline transition-colors ${
                on
                  ? HERE
                  : "text-[color:var(--p-text-muted)]! hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]!"
              }`}
            >
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-md ${a.color} ${(a.soon || a.locked) && !on ? "opacity-60" : ""}`}
              >
                <PortalIcon name={a.icon} className="size-[18px]" />
              </span>
              <span className={`min-w-0 flex-1 truncate text-sm ${on ? "font-bold" : "font-medium"} ${fade}`}>{a.title}</span>
              {names && a.locked && (
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-[color:var(--p-text-faint)]">locked</span>
              )}
              {names && a.soon && !a.locked && (
                <span className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-[color:var(--p-text-faint)]">soon</span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
    );
  };

  return (
    <>
      {/* Wider screens: docked panel. The aside holds the space on the page; the panel inside
          can grow past it, so sliding out never pushes the page. */}
      <aside
        aria-label="Apps"
        // While widgets are being arranged it's dimmed and off, so a stray click can't leave the page.
        inert={held}
        className={`sticky top-[61px] z-[35] hidden shrink-0 self-start transition-[width] duration-200 ${dash ? "lg:pointer-fine:block" : "md:block"} motion-reduce:transition-none ${
          collapsed ? "w-[60px]" : "w-60"
        }`}
      >
        <div
          // Mouse only: a tap on a touch screen should just open the app.
          onPointerEnter={(e) => e.pointerType === "mouse" && Date.now() - slidIn.current > 400 && setPeek(true)}
          onPointerLeave={() => setPeek(false)}
          // Keyboard: open while tabbing through. A mouse click also focuses, but must not hold it open.
          onFocus={(e) => e.target.matches(":focus-visible") && setPeek(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(":hover") && setPeek(false)}
          className={`max-h-[calc(100dvh-61px)] overflow-x-hidden overflow-y-auto rounded-r-xl border-2 border-l-0 border-[color:var(--p-border-strong)] bg-[color:var(--p-bg)] bg-[linear-gradient(var(--p-surface-strong),var(--p-surface-strong))] px-2 py-3 transition-[width,box-shadow] duration-200 motion-reduce:transition-none ${
            wide ? "w-60" : "w-[60px] [scrollbar-width:none]"
          } ${collapsed && wide ? "shadow-[8px_4px_24px_rgba(0,0,0,0.3)]" : ""} ${held ? "[&>*]:opacity-45" : ""}`}
        >
          <div className="mb-2 flex items-center gap-3 pl-1.5">
            <button
              type="button"
              onClick={toggle}
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Keep apps panel open" : "Collapse apps panel"}
              title={collapsed ? "Keep open" : "Collapse"}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-4 transition-transform ${collapsed ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
            <span
              className={`font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)] transition-opacity duration-200 motion-reduce:transition-none ${wide ? "opacity-100" : "opacity-0"}`}
            >
              Apps
            </span>
          </div>
          {list(wide)}
        </div>
      </aside>

      {/* Phones: button + slide-out drawer */}
      {!dash && <button
        type="button"
        onClick={() => setDrawer(true)}
        aria-label="Open apps list"
        aria-expanded={drawer}
        onFocus={() => setTucked(false)}
        className={`fixed left-4 flex items-center rounded-full border border-[color:var(--p-accent-strong)] bg-[color:var(--p-cta-bg)] font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-cta-text)] shadow-[0_6px_18px_rgba(0,0,0,0.3)] md:hidden ${
          small
            ? `bottom-24 z-30 size-11 justify-center transition-transform duration-200 motion-reduce:transition-none ${tucked ? "-translate-x-[calc(100%-0.25rem)] opacity-80" : ""}`
            : "bottom-4 z-40 gap-2 px-4 py-2.5"
        }`}
      >
        <AppsGlyph className={small ? "size-5" : "size-4"} />
        {!small && "Apps"}
      </button>}
      {!dash && <div className={`fixed inset-0 z-50 md:hidden ${drawer ? "" : "pointer-events-none"}`} aria-hidden={!drawer}>
        <div
          onClick={() => setDrawer(false)}
          className={`absolute inset-0 bg-black/45 transition-opacity duration-200 ${drawer ? "opacity-100" : "opacity-0"}`}
        />
        <aside
          aria-label="Apps"
          className={`absolute inset-y-0 left-0 w-64 max-w-[80vw] overflow-y-auto border-r border-[color:var(--p-border-strong)] bg-[color:var(--p-bg)] px-2 py-3 shadow-[8px_0_24px_rgba(0,0,0,0.3)] transition-transform duration-200 motion-reduce:transition-none ${
            drawer ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="mb-2 flex items-center justify-between pl-2">
            <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Apps</span>
            <button
              type="button"
              onClick={() => setDrawer(false)}
              aria-label="Close apps list"
              tabIndex={drawer ? 0 : -1}
              className="flex size-8 items-center justify-center rounded-md text-lg text-[color:var(--p-text-muted)] hover:bg-[color:var(--p-hint-bg)]"
            >
              ×
            </button>
          </div>
          {list(true)}
        </aside>
      </div>}
    </>
  );
}

/** 2×2 grid: the "Apps" symbol, used for the portal-home link and the phone button. */
function AppsGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}
