"use client";
import { useState } from "react";

/** Copies the full address, for the site you're on now. */
export default function CopyLink({ path, className }: { path: string; className: string }) {
  const [state, setState] = useState("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.origin + path); setState("✓ Copied"); } catch { setState("Couldn't copy"); }
    setTimeout(() => setState(""), 2000);
  };
  return <button type="button" onClick={copy} aria-label={`Copy the link to ${path}`} className={className}><span aria-live="polite">{state || "Copy link"}</span></button>;
}
