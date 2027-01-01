"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Pages with nothing to go back to.
const NO_BACK = new Set(["/portal", "/portal/pending", "/portal/dashboard"]);
// Folders that have no page of their own; skip past them when going up.
const NO_PAGE = new Set(["/portal/calendar/admin", "/portal/inventory/admin", "/portal/tasks/admin", "/portal/checklists/admin"]);
// Same, for folders with a changing name (/portal/finances/ledger/expense has no page; its [id] child does).
const NO_PAGE_RE = [/^\/portal\/finances\/ledger\/[^/]+$/];
// Folders that have no page of their own but an obvious place to go instead.
const GO_TO: Record<string, string> = {
  "/portal/training/edit": "/portal/training/manage", // editing a module → Write modules
  "/portal/training/m": "/portal/training/catalog", // a module → Catalog
  "/portal/training/t": "/portal/training/catalog", // a track → Catalog
  "/portal/inventory/p": "/portal/inventory/parts", // a part → Parts
  "/portal/inventory/l": "/portal/inventory/locations", // a bin → Locations
  "/portal/documentation/d": "/portal/documentation/browse", // a doc → Browse
  "/portal/tasks/b": "/portal/tasks/boards", // a board → Boards
  "/portal/tasks/t": "/portal/tasks", // a task → My tasks
  "/portal/checklists/l": "/portal/checklists", // a checklist → Lists
};

/** One level up the portal: /portal/calendar/settings → /portal/calendar → /portal. */
function parentOf(path: string): string {
  let p = path.replace(/\/+$/, "");
  do {
    p = p.slice(0, p.lastIndexOf("/")) || "/portal";
  } while (NO_PAGE.has(p) || NO_PAGE_RE.some((r) => r.test(p)));
  if (GO_TO[p]) return GO_TO[p];
  return p.startsWith("/portal") ? p : "/portal";
}

/** "← Back" in the top-left corner of every portal page (styled like the calendar's New event button, but bigger). */
export default function PortalBackButton({ calendarTabs = false, eventsTabs = false, purchasesTabs = false }: { /** The Calendar / Team Events / Purchases has its new look, with tabs under the header. */ calendarTabs?: boolean; eventsTabs?: boolean; purchasesTabs?: boolean }) {
  const pathname = usePathname().replace(/\/+$/, "") || "/";
  if (NO_BACK.has(pathname) || !pathname.startsWith("/portal/")) return null;
  // Inventory has its tabs on top and its own bar on a phone, so it has no Back button at any width.
  if (/^\/portal\/inventory(\/|$)/.test(pathname)) return null;
  const href = parentOf(pathname);
  // On wider screens Tasks, Checklists, Competition, Documentation, Attendance, Settings and Team Credentials have their tabs right under the header, with the apps panel beside them.
  const phoneOnly = /^\/portal\/(tasks|checklists|scouting|documentation|attendance|settings|credentials)(\/|$)/.test(pathname) || (calendarTabs && /^\/portal\/calendar(\/|$)/.test(pathname))
    || (eventsTabs && /^\/portal\/events(\/|$)/.test(pathname)) || (purchasesTabs && /^\/portal\/purchases(\/|$)/.test(pathname));
  return (
    <div className={`mx-auto max-w-[1700px] px-4 pt-6 sm:px-6${phoneOnly ? " md:hidden" : ""}`}>
      <Link
        href={href}
        aria-label={href === "/portal" ? "Back to the portal home" : "Back"}
        className="inline-flex items-center gap-2 rounded-lg border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-5 py-2.5 text-base font-bold text-[color:var(--p-cta-text)] no-underline shadow-[0_4px_14px_rgba(0,0,0,0.18)] transition hover:-translate-x-0.5 hover:bg-[color:var(--p-cta-hover-bg)] hover:text-[color:var(--p-cta-text)]"
      >
        <span aria-hidden className="text-lg leading-none">←</span>
        Back
      </Link>
    </div>
  );
}
