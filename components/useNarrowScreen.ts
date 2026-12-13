"use client";
import { useEffect, useState } from "react";

/** True on phone-width screens (640px and below, Tailwind's `sm` break). */
export default function useNarrowScreen(query = "(max-width: 640px)") {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const set = () => setNarrow(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, [query]);
  return narrow;
}
