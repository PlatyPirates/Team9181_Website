"use client";

import { useEffect, useState } from "react";

export interface ToastDetail { message: string; tone?: "ok" | "error" }

/** Show a snackbar from anywhere on the page: `showToast("Saved")`. */
export function showToast(message: string, tone: "ok" | "error" = "ok") {
  window.dispatchEvent(new CustomEvent<ToastDetail>("portal-toast", { detail: { message, tone } }));
}

/**
 * Snackbar host. Lives at the top of the page, outside the lists that refresh after
 * a save, so a message survives the list re-rendering underneath it.
 */
export default function Toaster() {
  const [toast, setToast] = useState<(ToastDetail & { id: number }) | null>(null);

  useEffect(() => {
    const onToast = (e: Event) => setToast({ ...(e as CustomEvent<ToastDetail>).detail, id: Date.now() });
    window.addEventListener("portal-toast", onToast);
    return () => window.removeEventListener("portal-toast", onToast);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  const error = toast.tone === "error";
  return (
    <div
      key={toast.id}
      role={error ? "alert" : "status"}
      className={`fixed bottom-6 left-1/2 z-[100] flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
        error
          ? "border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] text-[color:var(--p-error-text)]"
          : "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
      }`}
    >
      <span aria-hidden="true">{error ? "⚠" : "✓"}</span>
      <span>{toast.message}</span>
      <button type="button" onClick={() => setToast(null)} className="ml-2 opacity-80 hover:opacity-100" aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
