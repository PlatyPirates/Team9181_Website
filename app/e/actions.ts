"use server";
// Guest sign-ups (no portal account) through a team event's guest link.
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export type GuestState = { ok?: boolean; error?: string; message?: string };
const COOKIE = "evt_guest";
const UUID = /^[0-9a-f-]{36}$/i;
const TOKEN = /^[\w-]{20,64}$/;

/** sha256 of this browser's guest key (made on first sign-up), so guests can change only what they added. */
export async function guestKeyHash(create: boolean): Promise<string | null> {
  const jar = await cookies();
  let key = jar.get(COOKIE)?.value ?? "";
  if (!/^[0-9a-f]{64}$/.test(key)) {
    if (!create) return null;
    key = randomBytes(32).toString("hex");
    jar.set(COOKIE, key, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 400 });
  }
  return createHash("sha256").update(key).digest("hex");
}

const fail = (e: { message?: string } | null): GuestState => ({ error: (e?.message ?? "Something went wrong. Try again.").replace(/^.*?ERROR:\s*/, "") });

export async function guestClaim(token: string, slotId: string, name: string, qty: number, note: string): Promise<GuestState> {
  if (!TOKEN.test(token) || !UUID.test(slotId)) return { error: "This link isn't working." };
  const key = await guestKeyHash(true);
  const sb = await createClient();
  const { error } = await sb.rpc("evt_guest_claim", {
    p_token: token, p_slot: slotId, p_name: name.trim().slice(0, 80), p_qty: Math.round(qty) || 1, p_note: note.slice(0, 300), p_key: key,
  });
  if (error) return fail(error);
  return { ok: true, message: "Thanks! You're signed up." };
}

export async function guestUnclaim(token: string, claimId: string): Promise<GuestState> {
  if (!TOKEN.test(token) || !UUID.test(claimId)) return { error: "This link isn't working." };
  const key = await guestKeyHash(false);
  if (!key) return { error: "You can only remove sign-ups made on this device." };
  const sb = await createClient();
  const { error } = await sb.rpc("evt_guest_unclaim", { p_token: token, p_claim: claimId, p_key: key });
  if (error) return fail(error);
  return { ok: true };
}

export async function guestOrder(token: string, slotId: string, name: string, body: string): Promise<GuestState> {
  if (!TOKEN.test(token) || !UUID.test(slotId)) return { error: "This link isn't working." };
  const key = await guestKeyHash(true);
  const sb = await createClient();
  const { error } = await sb.rpc("evt_guest_order", { p_token: token, p_slot: slotId, p_name: name.trim().slice(0, 80), p_body: body.slice(0, 1000), p_key: key });
  if (error) return fail(error);
  return { ok: true, message: body.trim() ? "Order saved." : "Order removed." };
}
