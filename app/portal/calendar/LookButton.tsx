"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { CAL_LOOK_COOKIE, type CalLook } from "@/lib/calendar/look";

/** Switches the Calendar between the new and the old layout. Remembered on this device. Team Events uses it with its own cookie. */
export default function LookButton({ look, className, role, cookie = CAL_LOOK_COOKIE }: { look: CalLook; className: string; role?: string; cookie?: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const swap = () => {
    document.cookie = `${cookie}=${look === "new" ? "classic" : "new"}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  };
  return (
    <button type="button" role={role} onClick={swap} disabled={busy} className={className}>
      {busy ? "Switching…" : look === "new" ? "Use the old look" : "Use the new look"}
    </button>
  );
}
