"use client";
// Keeps the Attendance tile on the portal home right after a check-in somewhere else (the scan page, the kiosk,
// another browser). Asks Supabase one small question when the home page or the app is opened again, and only
// loads the page again when the answer is different.
import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { useOnReturn } from "@/lib/use-on-return";

export default function AttTileSync({ me, since }: { me: string; /** When the hours the tile shows started, or null for none. */ since: string | null }) {
  const router = useRouter();
  const look = useCallback(async () => {
    const { data, error } = await createClient().from("att_sessions").select("started_at").eq("member_id", me).is("ended_at", null).maybeSingle();
    if (error) return;
    const now = data ? Date.parse(data.started_at as string) : 0;
    if (now !== (since ? Date.parse(since) : 0)) router.refresh();
  }, [me, since, router]);
  useOnReturn(look);
  return null;
}
