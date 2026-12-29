"use client";
import { useState } from "react";

const SEEN = "calendar-app-hint";

/** How to put the app on the Home Screen. Not shown once it's there. */
export function Install() {
  const [apple] = useState(() => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
  return (
    <p className="mb-0! min-w-0 flex-1 text-sm text-[color:var(--p-text)] [@media(display-mode:standalone)]:hidden">
      <b>Keep this on your Home Screen.</b> {apple ? "In Safari, tap Share, then Add to Home Screen." : "Open the browser's menu, then Install app or Add to Home screen."}
    </p>
  );
}

/** The same, as a line above the views until it's closed. */
export function InstallStrip() {
  const [on, setOn] = useState(() => { try { return !localStorage.getItem(SEEN); } catch { return false; } });
  if (!on) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-[color:var(--p-hint-border)] bg-[color:var(--p-hint-bg)] py-1.5 pl-4 pr-1 [@media(display-mode:standalone)]:hidden">
      <Install />
      <button type="button" aria-label="Close" className="grid size-10 shrink-0 place-items-center text-2xl leading-none text-[color:var(--p-text-muted)]" onClick={() => { setOn(false); try { localStorage.setItem(SEEN, "1"); } catch { /* private window */ } }}>×</button>
    </div>
  );
}
