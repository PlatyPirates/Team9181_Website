"use client";
// Keeps the camera on and reports every QR code it sees, for reading one tablet after another.
import { useEffect, useRef, useState } from "react";
import { Btn } from "./ui";

export function Scan({ onCode, good }: { onCode: (text: string) => void; /** Flashes the frame green. */ good: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | "denied" | "none">("starting");
  const [again, setAgain] = useState(0);
  const cb = useRef(onCode);
  useEffect(() => { cb.current = onCode; }, [onCode]);

  useEffect(() => {
    let stop = false, stream: MediaStream | null = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setState("none"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      } catch { if (!stop) setState("denied"); return; }
      const v = video.current;
      if (stop || !v) { stream.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = stream;
      await v.play().catch(() => {});
      setState("on");
      const BD = window.BarcodeDetector;
      if (BD && (await BD.getSupportedFormats?.().catch(() => [] as string[]))?.includes("qr_code")) {
        const d = new BD({ formats: ["qr_code"] });
        while (!stop) {
          for (const f of await d.detect(v).catch(() => [])) if (f.rawValue) cb.current(f.rawValue);
          await new Promise((r) => setTimeout(r, 90));
        }
        return;
      }
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        if (stop) return;
        const reader = new BrowserQRCodeReader(), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!;
        // Each look uses a different crop, size and turn, because a code that's missed in one often reads in another.
        const looks = [[1, 960], [0.8, 800], [0.9, 640], [0.65, 720]] as const, turns = [0, 8, -8, 15];
        for (let i = 0; !stop; i++) {
          const [part, size] = looks[i % looks.length]!, side = Math.min(v.videoWidth, v.videoHeight) * part;
          if (side && !v.paused) {
            c.width = c.height = Math.min(size, Math.round(side));
            g.translate(c.width / 2, c.height / 2);
            g.rotate((turns[Math.floor(i / 4) % 4]! * Math.PI) / 180);
            g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, -c.width / 2, -c.height / 2, c.width, c.height);
            try { cb.current(reader.decodeFromCanvas(c).getText()); } catch { /* no code in this one */ }
          }
          await new Promise((r) => setTimeout(r, 50));
        }
      } catch { if (!stop) setState("none"); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [again]);

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={video} playsInline muted className={`aspect-square max-h-[60vh] w-full object-cover ${state === "on" ? "" : "invisible"}`} />
      {state === "on"
        ? <div aria-hidden className={`pointer-events-none absolute inset-[7%] rounded-2xl border-4 ${good ? "border-[#4ade80]" : "border-white/80"}`} />
        : (
          <div className="absolute inset-0 grid place-items-center p-5 text-center text-white">
            {state === "starting" ? "Starting the camera…" : state === "denied" ? (
              <div><p>The camera is blocked. Allow it for this site in the browser&apos;s settings, then try again.</p><Btn onClick={() => { setState("starting"); setAgain((n) => n + 1); }}>Try again</Btn></div>
            ) : "This device can't use its camera here."}
          </div>
        )}
    </div>
  );
}
