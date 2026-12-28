"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CAL_LOOK_COOKIE, type CalLook } from "@/lib/calendar/look";

/** Switches the Calendar between the new and the old layout. Remembered on this device. */
export default function LookButton({ look, className, role }: { look: CalLook; className: string; role?: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const swap = () => {
    document.cookie = `${CAL_LOOK_COOKIE}=${look === "new" ? "classic" : "new"}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <button type="button" role={role} onClick={swap} disabled={busy} className={className}>
      {busy ? "Switching…" : look === "new" ? "Use the old look" : "Use the new look"}
    </button>
  );
}
