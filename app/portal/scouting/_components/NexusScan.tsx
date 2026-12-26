"use client";
// Reads a team's Nexus QR code from the camera, a photo of the handout, or a handheld scanner that types what it reads.
import { useRef, useState } from "react";
import { Scan } from "@/app/scout/_components/Scan";
import { readTeamCode, type TeamCode } from "@/lib/nexus";
import { btnGhost, card, inputCls, muted } from "./ui";

/** Every size and part is worth a try, because a code that's missed in one often reads in another. */
async function readPhoto(file: File): Promise<string | null> {
  const pic = await createImageBitmap(file), { BrowserQRCodeReader } = await import("@zxing/browser"), reader = new BrowserQRCodeReader();
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!;
  const parts = [[0, 0, 1, 1], [0.5, 0, 0.5, 1], [0, 0, 0.5, 1], [0, 0.5, 1, 0.5], [0, 0, 1, 0.5], [0.2, 0.2, 0.6, 0.6]] as const;
  try {
    for (const [x, y, w, h] of parts) for (const size of [1400, 900, 500]) {
      const pw = pic.width * w, ph = pic.height * h, k = Math.min(3, size / Math.max(pw, ph)), edge = 24;
      c.width = Math.round(pw * k) + edge * 2; c.height = Math.round(ph * k) + edge * 2;
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(pic, pic.width * x, pic.height * y, pw, ph, edge, edge, c.width - edge * 2, c.height - edge * 2);
      try { return reader.decodeFromCanvas(c).getText(); } catch { /* not in this one */ }
    }
    return null;
  } finally { pic.close(); }
}

export function NexusScan({ onEvent, onClose }: { onEvent: (code: TeamCode) => void; onClose: () => void }) {
  const [said, setSaid] = useState<string | null>(null), [typed, setTyped] = useState(""), [busy, setBusy] = useState(false);
  // The camera can read the same code again before this closes.
  const done = useRef(false);
  const got = (text: string) => { if (done.current) return; const r = readTeamCode(text); done.current = !!r; if (r) onEvent(r); else setSaid("That isn't a Nexus team code. It's on the handout that says \"Scan for queuing notifications\"."); };
  const photo = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setSaid(null);
    const text = await readPhoto(file).catch(() => null);
    setBusy(false);
    if (text) got(text); else setSaid("Couldn't find a QR code in that picture. Try one that's closer and sharp.");
  };
  return (
    <section aria-label="Scan the Nexus QR code" className={`${card} mb-4 grid gap-3 p-4 sm:max-w-md`}>
      <p className={`m-0 text-sm ${muted}`}>Point the camera at our team&apos;s Nexus QR code, or read it with a handheld scanner.</p>
      <Scan onCode={got} good={false} />
      {/* A handheld scanner types the link and presses Enter. Ready at once, except on phones, where the keyboard would pop up. */}
      <form onSubmit={(e) => { e.preventDefault(); if (typed.trim()) got(typed); setTyped(""); }}>
        <label className="text-sm font-semibold">Handheld scanner<input autoFocus={matchMedia("(pointer: fine)").matches} type="password" autoComplete="off" data-1p-ignore data-lpignore="true" className={inputCls} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Click here, then scan" /></label>
      </form>
      {said && <p role="alert" className="m-0 text-sm font-semibold">{said}</p>}
      <div className="flex flex-wrap gap-2">
        <label className={`${btnGhost} cursor-pointer focus-within:ring-2`}>{busy ? "Reading…" : "Use a picture instead"}<input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
      </div>
    </section>
  );
}
