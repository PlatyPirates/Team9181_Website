"use client";
import { useState } from "react";

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
      }}
      className="rounded border border-white/25 px-2 py-0.5 font-mono text-[0.62rem] uppercase tracking-[0.1em] text-white/80 hover:bg-white/10"
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** Image that opens full size on click. */
export function ZoomImage({ src, alt, zoom }: { src: string; alt: string; zoom: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy"
        className={`mx-auto block h-auto max-h-[70vh] max-w-full rounded-lg ${zoom ? "cursor-zoom-in" : ""}`}
        onClick={zoom ? () => setOpen(true) : undefined} />
      {open && (
        <button type="button" aria-label="Close" onClick={() => setOpen(false)}
          className="fixed inset-0 z-[100] grid cursor-zoom-out place-items-center bg-black/85 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="max-h-full max-w-full rounded" />
        </button>
      )}
    </>
  );
}
