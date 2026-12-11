"use client";
// One shared Supabase Realtime presence channel for the portal. Every open portal
// tab of an active member announces { name, role, app }; the Lead's "Who's online"
// panel listens. Browser ↔ Supabase only: costs no Vercel server time.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/client";

export interface PresenceMeta { name: string; role: string; app: string; since: string }
export type Online = (PresenceMeta & { id: string; tabs: number })[];

const TOPIC = "portal-presence";
let channel: RealtimeChannel | null = null;
let me: { id: string; meta: PresenceMeta } | null = null;
let joined = false;
let online: Online = [];
const listeners = new Set<() => void>();

function readState() {
  if (!channel) return;
  const st = channel.presenceState<PresenceMeta>();
  online = Object.entries(st)
    .map(([id, metas]) => ({ id, ...(metas[0] as unknown as PresenceMeta), tabs: metas.length }))
    .sort((a, b) => a.name.localeCompare(b.name));
  listeners.forEach((l) => l());
}

function ensure(key: string) {
  if (channel) return channel;
  channel = createClient().channel(TOPIC, { config: { presence: { key } } });
  channel.on("presence", { event: "sync" }, readState).subscribe((status) => {
    joined = status === "SUBSCRIBED";
    if (joined && me) void channel!.track(me.meta);
  });
  return channel;
}

/** Announce this tab (called by PresenceTracker in the portal layout). */
export function track(id: string, meta: PresenceMeta) {
  me = { id, meta };
  const ch = ensure(id);
  if (joined) void ch.track(meta);
}

/** Listen to the online list (the Lead panel). */
export function subscribeOnline(viewerId: string, cb: () => void) {
  ensure(viewerId);
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
export const getOnline = () => online;
const EMPTY: Online = [];
export const getOnlineServer = () => EMPTY;
