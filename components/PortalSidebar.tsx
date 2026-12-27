"use client";

import { useEffect, useState } from "react";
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

// Pages that aren't inside an app: no side panel there.
const NO_PANEL = new Set(["/portal", "/portal/pending", "/portal/dashboard"]);

const inApp = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + "/");

/**
 * App switcher on the left of every portal app page.
 * Wider screens: a panel that collapses to an icon rail; the choice is kept in a cookie
 * so the server renders it the same way next time (no flash). Hovering the rail (or
 * tabbing into it) slides the names out over the page, without moving the page.
 * Phones: hidden behind an "Apps" button and opens as a drawer, always closed to start.
 */
export default function PortalSidebar({ apps, initial }: { apps: SidebarApp[]; initial: SidebarState }) {
  const pathname = usePathname().replace(/\/+$/, "") || "/";
  const [collapsed, setCollapsed] = useState(initial === "collapsed");
  const [peek, setPeek] = useState(false); // rail only: names are out while hovered / tabbed into
  const [drawer, setDrawer] = useState(false);
  // Tasks, Competition and Settings have their own bar along the bottom of a phone, so there the button is just the icon, above the bar.
  const small = inApp(pathname, "/portal/tasks") || inApp(pathname, "/portal/scouting") || inApp(pathname, "/portal/settings");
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

  if (NO_PANEL.has(pathname) || !pathname.startsWith("/portal/")) return null;
  const current = apps.find((a) => inApp(pathname, a.href))?.key;

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    setPeek(false); // collapsing shrinks right away; it slides out again on the next hover
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };

  // Names are showing: pinned open, or slid out over the page.
  const wide = !collapsed || peek;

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
          href="/portal/dashboard"
          prefetch={false}
          className="flex items-center gap-3 rounded-lg p-1.5 text-[color:var(--p-text-muted)]! no-underline transition-colors hover:bg-[color:var(--p-hint-bg)] hover:text-[color:var(--p-text)]!"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]">
            <PortalIcon name="dashboard" className="size-[18px]" />
          </span>
          <span className={`min-w-0 flex-1 truncate text-sm font-medium ${fade}`}>My Dashboard</span>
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
                  ? "bg-[color:var(--p-hint-bg)] shadow-[inset_3px_0_0_var(--p-accent)] text-[color:var(--p-text)]!"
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
        className={`sticky top-[61px] z-[35] hidden shrink-0 self-start transition-[width] duration-200 md:block motion-reduce:transition-none ${
          collapsed ? "w-[60px]" : "w-60"
        }`}
      >
        <div
          // Mouse only: a tap on a touch screen should just open the app.
          onPointerEnter={(e) => e.pointerType === "mouse" && setPeek(true)}
          onPointerLeave={() => setPeek(false)}
          // Keyboard: open while tabbing through. A mouse click also focuses, but must not hold it open.
          onFocus={(e) => e.target.matches(":focus-visible") && setPeek(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(":hover") && setPeek(false)}
          className={`max-h-[calc(100dvh-61px)] overflow-x-hidden overflow-y-auto rounded-r-xl border-2 border-l-0 border-[color:var(--p-border-strong)] bg-[color:var(--p-bg)] bg-[linear-gradient(var(--p-surface-strong),var(--p-surface-strong))] px-2 py-3 transition-[width,box-shadow] duration-200 motion-reduce:transition-none ${
            wide ? "w-60" : "w-[60px] [scrollbar-width:none]"
          } ${collapsed && peek ? "shadow-[8px_4px_24px_rgba(0,0,0,0.3)]" : ""}`}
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
      <button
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
      </button>
      <div className={`fixed inset-0 z-50 md:hidden ${drawer ? "" : "pointer-events-none"}`} aria-hidden={!drawer}>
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
      </div>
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
