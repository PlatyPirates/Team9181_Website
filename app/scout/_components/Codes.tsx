"use client";
// Shows data as QR codes. More than one code loops, and the other device collects them in any order.
import { useEffect, useMemo, useState } from "react";
import { codePath, toCodes, type Parcel } from "@/lib/scouting-qr";
import { muted } from "./ui";

export function Codes({ parcel, label }: { parcel: Parcel; label: string }) {
  const [made, setMade] = useState<{ for: Parcel; codes: string[] } | null>(null);
  const [i, setI] = useState(0);
  useEffect(() => {
    let on = true;
    toCodes(parcel).then((codes) => { if (on) { setMade({ for: parcel, codes }); setI(0); } });
    return () => { on = false; };
  }, [parcel]);
  const codes = made?.for === parcel ? made.codes : null;
  const n = codes?.length ?? 0;
  useEffect(() => {
    // Goes round twice: the second time each code is drawn differently, in case the camera can't read the first.
    if (!n) return;
    const t = setInterval(() => setI((x) => (x + 1) % (n * 2)), n > 1 ? 300 : 1500);
    return () => clearInterval(t);
  }, [n]);
  useStayAwake();
  const now = codes?.[i % n];
  const level = i < n ? "M" : "L";
  const { d, size } = useMemo(() => (now ? codePath(now, level) : { d: "", size: 1 }), [now, level]);
  return (
    <div className="mx-auto w-full max-w-[min(100%,58vh)] text-center">
      <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={label} data-codes={n || undefined} className="block aspect-square w-full rounded-xl bg-white">
        <rect width={size} height={size} fill="#fff" /><path d={d} fill="#000" />
      </svg>
      {n > 1 && <div className={`mt-1 text-sm tabular-nums ${muted}`}>Code {(i % n) + 1} of {n}. Hold still until the phone has them all.</div>}
    </div>
  );
}

/** Stops the screen going dark while a code is showing or a match is on. */
export function useStayAwake() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, on = true;
    const take = async () => {
      if (document.visibilityState !== "visible") return;
      const l = await navigator.wakeLock?.request("screen").catch(() => null);
      if (!on) l?.release(); else lock = l ?? null;
    };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { on = false; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, []);
}
