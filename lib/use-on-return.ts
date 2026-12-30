"use client";
// Next.js keeps the last few pages in memory, hidden, exactly as they were left, and a Home Screen app that is
// opened again also shows its old page. An iPhone has no way to reload there, so pages that show something live use these.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Runs `cb` when the app or tab is opened again and when this page is shown again, and also when it first appears. */
export function useOnReturn(cb: () => void) {
  const latest = useRef(cb);
  useEffect(() => { latest.current = cb; }, [cb]);
  useEffect(() => {
    // Effects start again each time Next.js brings a kept page back.
    latest.current();
    const vis = () => { if (document.visibilityState === "visible") latest.current(); };
    const back = (e: PageTransitionEvent) => { if (e.persisted) latest.current(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("pageshow", back);
    return () => { document.removeEventListener("visibilitychange", vis); window.removeEventListener("pageshow", back); };
  }, []);
}

/** Goes up by one each time Next.js brings this page back. Use it as a key to start the page over. */
export function useVisit(): number {
  const [n, setN] = useState(0);
  const left = useRef(0);
  useLayoutEffect(() => {
    // The short wait is for React's development mode, which starts every effect twice in a row.
    if (left.current && performance.now() - left.current > 30) setN((v) => v + 1);
    return () => { left.current = performance.now(); };
  }, []);
  return n;
}
