"use client";
import { useState } from "react";
import { btnSmall } from "./ui";

/** Copies a tracking number, to paste into any tracker. */
export function CopyNumber({ number }: { number: string }) {
  const [state, setState] = useState<"" | "Copied" | "Select it to copy">("");
  const copy = async () => {
    try { await navigator.clipboard.writeText(number); setState("Copied"); } catch { setState("Select it to copy"); }
    setTimeout(() => setState(""), 2000);
  };
  return <button type="button" className={btnSmall} onClick={copy} aria-label={`Copy ${number}`}><span aria-live="polite">{state || "Copy"}</span></button>;
}
