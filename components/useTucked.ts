"use client";
import { useEffect, useState } from "react";

/** For a floating phone button: true while scrolling down, so it can tuck into the edge and not cover what's being read. */
export function useTucked(on = true) {
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    if (!on) return;
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setTucked(y > last && y > 80);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [on]);
  return [on && tucked, setTucked] as const;
}
