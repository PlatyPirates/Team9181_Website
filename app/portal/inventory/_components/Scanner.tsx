"use client";
// Camera barcode / QR reader. Uses the browser's own BarcodeDetector where there is one (Chrome,
// Android, recent Safari on Mac), and otherwise loads ZXing (iPhone Safari, Firefox) on demand,
// so the scanner code only downloads when someone opens the camera.
import { useEffect, useRef, useState } from "react";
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

/**
 * Shows the camera and calls onScan once with the first code it reads, then turns the camera off.
 * Remount it (change its key) to scan again.
 */
export default function CameraScanner({ onScan, square = true }: { onScan: (value: string, format: string) => void; square?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>("starting");
  const done = useRef(onScan);
  useEffect(() => { done.current = onScan; }, [onScan]);

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    let zxingStop: (() => void) | null = null;
    const finish = (value: string, format: string) => {
      if (stop) return;
      stop = true;
      zxingStop?.();
      stream?.getTracks().forEach((t) => t.stop());
      navigator.vibrate?.(60);
      done.current(value, format);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setStatus("none"); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch {
        if (!stop) setStatus("denied");
        return;
      }
      if (stop || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = video.current;
      v.srcObject = stream;
      await v.play().catch(() => {});
      setStatus("on");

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
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 500 });
        const controls = await reader.decodeFromVideoElement(v, (result) => {
          if (!result) return;
          const fmt = String(BarcodeFormat[result.getBarcodeFormat()] ?? "").toLowerCase();
          finish(result.getText(), fmt);
        });
        zxingStop = () => controls.stop();
        if (stop) controls.stop();
      } catch {
        if (!stop) setStatus("none");
      }
    })();

    return () => {
      stop = true;
      zxingStop?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-xl bg-black">
      <video ref={video} playsInline muted className={`${square ? "aspect-square" : "aspect-video"} w-full object-cover ${status === "on" ? "" : "invisible"}`} />
      {status === "on" && (
        // Aim box: a wide frame suits both 1D barcodes and QR codes.
        <div aria-hidden className="pointer-events-none absolute inset-x-[10%] top-1/2 h-[38%] -translate-y-1/2 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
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
