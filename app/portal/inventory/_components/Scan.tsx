"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { codeFromScan, locHref, partHref } from "@/lib/inventory";
import { rpc } from "@/lib/inventory-client";
import { InvPage } from "./shell";
import { btnCta, card, inputCls, muted } from "./ui";

const noop = () => () => {};

interface Detector { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o: { formats: string[] }) => Detector } }

/**
 * Scans a label with the browser's own BarcodeDetector (Chrome / Android). Where that's missing (iPhone Safari),
 * the phone's Camera app opens the label link directly, so this page only needs the typed-code fallback.
 */
export default function Scan() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const supported = useSyncExternalStore(noop, () => !!(window.BarcodeDetector && navigator.mediaDevices?.getUserMedia), () => true);
  const [state, setStatus] = useState<"start" | "on" | "denied">("start");
  const status = supported ? state : "none";
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const go = async (raw: string) => {
    const c = codeFromScan(raw);
    if (!c) { setMsg("That isn't an Inventory label."); return false; }
    if (c.kind === "p") { router.push(partHref(c.code)); return true; }
    if (c.kind === "l") { router.push(locHref(c.code)); return true; }
    const hit = await rpc<{ kind: string; code: string } | null>("inv_lookup", { p_code: c.code }).catch(() => null);
    if (!hit) { setMsg(`No part, piece or location with code ${c.code}.`); return false; }
    router.push(hit.kind === "location" ? locHref(hit.code) : partHref(hit.code));
    return true;
  };

  useEffect(() => {
    if (!supported) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stop || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        setStatus("on");
        const det = new window.BarcodeDetector!({ formats: ["qr_code"] });
        while (!stop) {
          const found = await det.detect(video.current).catch(() => []);
          if (found[0] && (await go(found[0].rawValue))) return;
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch { setStatus("denied"); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [supported]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <InvPage eyebrow="Scan" title="Scan a label">
      <div className="grid max-w-md gap-4">
        <div className={`${card} overflow-hidden`}>
          <video ref={video} playsInline muted className={`aspect-square w-full bg-black object-cover ${status === "on" ? "" : "hidden"}`} />
          {status !== "on" && (
            <p className={`p-4 text-sm ${muted}`}>
              {status === "start" ? "Starting the camera…"
                : status === "denied" ? "Camera blocked. Allow the camera for this site, or type the code below."
                : "This browser can't read QR codes here. On an iPhone, point the Camera app at the label: it opens the part page. Or type the code below."}
            </p>
          )}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); go(code); }}>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="P-7K3D, C-41 or B3" aria-label="Label code" autoCapitalize="characters" className={`${inputCls} min-h-12 font-mono`} />
          <button type="submit" className={btnCta}>Go</button>
        </form>
        {msg && <p role="alert" className="text-sm text-[color:var(--p-error-text)]">{msg}</p>}
      </div>
    </InvPage>
  );
}
