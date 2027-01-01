"use client";
// Camera barcode / QR reader. Uses the browser's own BarcodeDetector where there is one (Chrome,
// Android, recent Safari on Mac), and otherwise loads ZXing (iPhone Safari, Firefox) on demand,
// so the scanner code only downloads when someone opens the camera.
import { useCallback, useEffect, useRef, useState } from "react";
import { muted } from "./ui";

interface Detected { rawValue: string; format: string }
interface Detector { detect: (v: HTMLVideoElement) => Promise<Detected[]> }
interface DetectorClass {
  new (o?: { formats: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
}
declare global { interface Window { BarcodeDetector?: DetectorClass } }

const WANT = ["qr_code", "data_matrix", "aztec", "pdf417", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "codabar", "itf"];

type Status = "starting" | "on" | "denied" | "none";

// Zoom and focus aren't in TypeScript's DOM types yet.
type CamCaps = MediaTrackCapabilities & { zoom?: { min: number; max: number }; focusMode?: string[] };
type CamSettings = MediaTrackSettings & { zoom?: number };
type CamSet = MediaTrackConstraintSet & { zoom?: number; focusMode?: string };
const tune = (t: MediaStreamTrack, set: CamSet) => t.applyConstraints({ advanced: [set] }).catch(() => {});

const LENS_KEY = "scanner-lens";
/** iPhone: the cameras that swap to the close-up lens by themselves, like the Camera app does. */
const AUTO_LENS = /back (triple|dual wide) camera/i;
const isBack = (d: MediaDeviceInfo) => d.kind === "videoinput" && /back|rear/i.test(d.label) && !/front/i.test(d.label);
/** Android names them "camera2 0, facing back"; 0 is the main one. Others can be fixed-focus wide or macro lenses. */
const ANDROID_MAIN = /^camera2? 0, facing back/i;

const open = (pick: MediaTrackConstraints) =>
  navigator.mediaDevices.getUserMedia({ video: { ...pick, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
const close = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

/**
 * Opens the back camera best at reading codes: the lens picked before on this device, else one that can focus
 * up close. Browsers often hand out a single lens that can't focus nearer than about 15 cm on newer phones.
 */
async function openCamera(wanted: string | null): Promise<{ stream: MediaStream; lenses: MediaDeviceInfo[] }> {
  let stream = await (wanted ? open({ deviceId: { exact: wanted } }).catch(() => open({ facingMode: "environment" })) : open({ facingMode: "environment" }));
  // Lens names are only readable once the camera is allowed.
  const lenses = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(isBack);
  const now = stream.getVideoTracks()[0]!;
  const id = now.getSettings().deviceId;
  if (!wanted || id !== wanted) {
    const best = lenses.find((d) => AUTO_LENS.test(d.label)) ?? lenses.find((d) => ANDROID_MAIN.test(d.label));
    if (best && best.deviceId !== id && !AUTO_LENS.test(now.label)) {
      close(stream); // phones allow one open camera at a time
      stream = await open({ deviceId: { exact: best.deviceId } }).catch(() => open({ facingMode: "environment" }));
    }
  }
  return { stream, lenses };
}

/**
 * Shows the camera and calls onScan once with the first code it reads, then turns the camera off.
 * Remount it (change its key) to scan again.
 */
export default function CameraScanner({ onScan, square = true }: { onScan: (value: string, format: string) => void; square?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const track = useRef<MediaStreamTrack | null>(null);
  const [lenses, setLenses] = useState<MediaDeviceInfo[]>([]);
  const [lens, setLens] = useState<string | null>(() => { try { return localStorage.getItem(LENS_KEY); } catch { return null; } });
  /** The camera's own zoom value for 1×, and the steps it can reach. */
  const [zoom, setZoom] = useState<{ base: number; steps: number[]; at: number } | null>(null);
  const done = useRef(onScan);
  useEffect(() => { done.current = onScan; }, [onScan]);

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const finish = (value: string, format: string) => {
      if (stop) return;
      stop = true;
      close(stream);
      navigator.vibrate?.(60);
      done.current(value, format);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setStatus("none"); return; }
      try {
        const cam = await openCamera(lens);
        stream = cam.stream;
        if (!stop) setLenses(cam.lenses);
      } catch {
        if (!stop) setStatus("denied");
        return;
      }
      if (stop || !video.current) { close(stream); return; }
      const v = video.current;
      v.srcObject = stream;
      await v.play().catch(() => {});
      if (stop) return;
      setStatus("on");

      const t = stream.getVideoTracks()[0]!;
      track.current = t;
      const caps = (t.getCapabilities?.() ?? {}) as CamCaps;
      if (caps.focusMode?.includes("continuous")) await tune(t, { focusMode: "continuous" });
      if (caps.zoom && caps.zoom.max > caps.zoom.min) {
        const z = (t.getSettings() as CamSettings).zoom ?? 1;
        // An iPhone's combined camera counts from its widest lens, so its normal 1× view is 2.
        const base = AUTO_LENS.test(t.label) && caps.zoom.min >= 1 && z <= 1 ? Math.min(2, caps.zoom.max) : z;
        if (base !== z) await tune(t, { zoom: base });
        const steps = [1, 2, 3, 4].filter((n) => base * n <= caps.zoom!.max);
        if (!stop) setZoom(steps.length > 1 ? { base, steps, at: 1 } : null);
      }
      if (stop) return;

      // 1. Built-in detector.
      const BD = window.BarcodeDetector;
      if (BD) {
        try {
          const supported = BD.getSupportedFormats ? await BD.getSupportedFormats() : WANT;
          const formats = WANT.filter((f) => supported.includes(f));
          if (formats.length) {
            const det = new BD({ formats });
            while (!stop) {
              const found = await det.detect(v).catch(() => [] as Detected[]);
              if (found[0]?.rawValue) { finish(found[0].rawValue, found[0].format); return; }
              await new Promise((r) => setTimeout(r, 150));
            }
            return;
          }
        } catch { /* fall through to ZXing */ }
      }

      // 2. ZXing, loaded only now.
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
        if (stop) return;
        const reader = new BrowserMultiFormatReader();
        const c = document.createElement("canvas");
        const g = c.getContext("2d", { willReadFrequently: true })!;
        // Looks at the whole picture, then closer and closer at its middle, so a small code held at a
        // distance (where the lens can focus) still reads. The sizes and slight turns vary because a code
        // that's missed in one look often reads in the next.
        const looks = [[1, 1280], [0.6, 1000], [0.35, 700], [0.8, 900], [0.5, 640], [0.35, 1000]] as const;
        const turns = [0, 7, -7];
        for (let i = 0; !stop; i++) {
          const [part, size] = looks[i % looks.length]!;
          const w = v.videoWidth * part, h = v.videoHeight * part;
          if (w && h && !v.paused) {
            const k = Math.min(1.5, size / Math.max(w, h));
            c.width = Math.round(w * k); c.height = Math.round(h * k);
            g.translate(c.width / 2, c.height / 2);
            g.rotate((turns[Math.floor(i / looks.length) % turns.length]! * Math.PI) / 180);
            g.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, -c.width / 2, -c.height / 2, c.width, c.height);
            let hit: ReturnType<typeof reader.decodeFromCanvas> | null = null;
            try { hit = reader.decodeFromCanvas(c); } catch { /* no code in this one */ }
            if (hit) { finish(hit.getText(), String(BarcodeFormat[hit.getBarcodeFormat()] ?? "").toLowerCase()); return; }
          }
          await new Promise((r) => setTimeout(r, 50));
        }
      } catch {
        if (!stop) setStatus("none");
      }
    })();

    return () => {
      stop = true;
      track.current = null;
      close(stream);
    };
  }, [lens]);

  const zoomTo = useCallback((n: number) => {
    setZoom((z) => z && { ...z, at: n });
    if (track.current && zoom) void tune(track.current, { zoom: zoom.base * n });
  }, [zoom]);
  const nextLens = () => {
    const id = track.current?.getSettings().deviceId;
    const next = lenses[(lenses.findIndex((d) => d.deviceId === id) + 1) % lenses.length]!;
    try { localStorage.setItem(LENS_KEY, next.deviceId); } catch { /* private window */ }
    setZoom(null); setStatus("starting"); setLens(next.deviceId);
  };
  const pill = "min-h-11 min-w-11 rounded-full px-3 font-mono text-sm font-bold";

  return (
    <div className="relative overflow-hidden rounded-xl bg-black">
      <video ref={video} playsInline muted className={`${square ? "aspect-square" : "aspect-video"} w-full object-cover ${status === "on" ? "" : "invisible"}`} />
      {status === "on" && (
        // Aim box: a wide frame suits both 1D barcodes and QR codes.
        <div aria-hidden className="pointer-events-none absolute inset-x-[10%] top-1/2 h-[38%] -translate-y-1/2 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
      )}
      {status === "on" && (zoom || lenses.length > 1) && (
        <div className="absolute inset-x-0 bottom-2 flex flex-wrap items-center justify-center gap-1.5 px-2">
          {zoom?.steps.map((n) => (
            <button key={n} type="button" onClick={() => zoomTo(n)} aria-pressed={zoom.at === n} aria-label={`Zoom ${n} times`}
              className={`${pill} ${zoom.at === n ? "bg-white text-black" : "bg-black/60 text-white"}`}>{n}×</button>
          ))}
          {lenses.length > 1 && <button type="button" onClick={nextLens} className={`${pill} bg-black/60 text-white`}>Switch lens</button>}
        </div>
      )}
      {status !== "on" && (
        <p className={`absolute inset-0 grid place-items-center p-4 text-center text-sm ${status === "starting" ? "text-white/80" : `bg-[color:var(--p-surface)] ${muted}`}`}>
          {status === "starting" ? "Starting the camera…"
            : status === "denied" ? "Camera blocked. Allow the camera for this site in your browser settings, or type the code below."
            : "This browser can't use the camera here. Type the code below, or use a USB scanner in the box."}
        </p>
      )}
    </div>
  );
}
