"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "./store";

/** Tells the Lead "Who's online" panel that this member has the portal open, and which app. */
export default function PresenceTracker({ id, name, role }: { id: string; name: string; role: string }) {
  const path = usePathname();
  const app = path.split("/")[2] || "home";
  useEffect(() => {
    track(id, { name, role, app, since: new Date().toISOString() });
  }, [id, name, role, app]);
  return null;
}
