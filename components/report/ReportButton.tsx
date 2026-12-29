"use client";
import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTucked } from "@/components/useTucked";
import type { PortalTheme } from "@/lib/portal-theme";
import { OPEN_REPORT } from "@/lib/reports";

// Loaded the first time someone opens it, so pages stay as light as they were.
const ReportDialog = dynamic(() => import("./ReportDialog"), { ssr: false });

export interface ReportApp { key: string; title: string; href: string }

const never = () => () => {};
const hasSession = () => document.cookie.split(";").some((c) => { const n = c.trim().split("=")[0]!; return n.startsWith("sb-") && n.includes("-auth-token"); });
/** The public pages are the same for everyone, so whether you're signed in is looked up in the browser. */
const useSignedIn = () => useSyncExternalStore(never, hasSession, () => false);

const watchTheme = (cb: () => void) => { const o = new MutationObserver(cb); o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); return () => o.disconnect(); };
const siteTheme = (): PortalTheme => (document.documentElement.dataset.theme === "dark" ? "dark" : "parchment");

const TYPING = "textarea, select, [contenteditable='true'], input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=file], [type=range], [type=color])";

/**
 * The "Report" tab on the right edge of every page. It sits in the page's margin, and on a phone it slides away while
 * scrolling down and is gone while typing, so it never covers a form.
 * In the portal: `theme` and `signedIn` are known. On the public site they're left out, and `visitors` says if anyone may use it.
 */
export default function ReportButton({ theme, signedIn, visitors = false, apps }: { theme?: PortalTheme; signedIn?: boolean; visitors?: boolean; apps?: ReportApp[] }) {
  const cookie = useSignedIn();
  const site = useSyncExternalStore(watchTheme, siteTheme, () => "parchment" as const);
  const me = signedIn ?? cookie;
  const show = signedIn !== undefined || me || visitors;
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false); // stays loaded after closing, so what was typed isn't lost
  const [typing, setTyping] = useState(false);
  const [tucked, setTucked] = useTucked(show);

  useEffect(() => {
    if (!show) return;
    const openIt = () => { setUsed(true); setOpen(true); };
    const focus = (e: FocusEvent) => setTyping(e.type === "focusin" && e.target instanceof Element && e.target.matches(TYPING));
    window.addEventListener(OPEN_REPORT, openIt);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", focus);
    return () => {
      window.removeEventListener(OPEN_REPORT, openIt);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", focus);
    };
  }, [show]);

  if (!show) return null;
  return (
    <div className="portal-root contents" data-portal-theme={theme ?? site}>
      <button type="button" aria-haspopup="dialog" aria-label="Report a problem or ask for a change" title="Report a problem or ask for a change"
        onFocus={() => setTucked(false)} onClick={() => { setUsed(true); setOpen(true); }}
        className={`fixed right-0 bottom-40 z-30 flex h-12 w-[26px] cursor-pointer items-center justify-center gap-1.5 rounded-l-lg border border-r-0 border-[#c9a24b] bg-[#6b1e2a] text-[#fff8e4] shadow-[0_4px_14px_rgba(0,0,0,0.3)] transition-transform duration-200 hover:bg-[#8a2c3b] motion-reduce:transition-none md:h-auto md:w-6 md:flex-col md:py-2.5 print:hidden ${
          typing ? "max-md:hidden" : ""} ${tucked ? "max-md:translate-x-[18px]" : ""}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 5h16v11H10l-5 4v-4H4z" /><path d="M12 8v3.5M12 13.6v.1" />
        </svg>
        <span aria-hidden className="hidden rotate-180 text-xs font-bold leading-none tracking-wide [writing-mode:vertical-rl] md:block">Report</span>
      </button>
      {used && <ReportDialog open={open} onClose={() => setOpen(false)} signedIn={me} apps={apps} />}
    </div>
  );
}

/** The same thing as a link, for the public site's footer. */
export function ReportLink({ visitors, className }: { visitors: boolean; className?: string }) {
  const me = useSignedIn();
  if (!me && !visitors) return null;
  return <><button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_REPORT))} className={`cursor-pointer underline underline-offset-3 ${className ?? ""}`}>Report a problem</button> · </>;
}
