"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { writeStudentAccess } from "@/lib/app-access";
import { getPurContext } from "@/lib/purchases-server";
import { parseAmount } from "@/lib/finance";
import { PUR_PERMS, type PurPerm } from "@/lib/purchases";
import { ROLE_KEYS } from "@/lib/funding";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const str = (fd: FormData, k: string, max = 400) => String(fd.get(k) ?? "").trim().slice(0, max);
const isPerm = (p: string): p is PurPerm => (PUR_PERMS as readonly string[]).includes(p);
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });

async function need(...perms: PurPerm[]) {
  const me = await requireMember("/portal/purchases/admin");
  const ctx = await getPurContext(me);
  if (!perms.some((p) => ctx.can(p))) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}
const refresh = () => revalidatePath("/portal/purchases", "layout");

// ---------------------------------------------------------------- permissions

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("manage_permissions");
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("pur_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("pur_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_permissions");
    if (!isPerm(perm) || !UUID.test(userId)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("pur_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("pur_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && YMD.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- settings

const dollars = (fd: FormData, k: string, d: number) => {
  const n = parseAmount(str(fd, k, 40));
  return n != null && n >= 0 ? n : d;
};

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need("settings");
    const s = ctx.settings;
    const small = dollars(fd, "small_max", s.small_max);
    const large = dollars(fd, "large_over", s.large_over);
    if (large < small) return { error: "The two-approver amount has to be at least the small limit." };
    const pct = parseFloat(str(fd, "overrun_pct"));
    const subteams = str(fd, "subteams", 2000).split(/[\n,]/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
    const { error } = await sb.from("pur_settings").update({
      small_max: small, large_over: large,
      signoff_over_budget: fd.get("signoff_over_budget") === "on",
      signoff_restricted: fd.get("signoff_restricted") === "on",
      overrun_pct: Number.isFinite(pct) && pct >= 0 && pct < 1000 ? pct : s.overrun_pct,
      overrun_abs: dollars(fd, "overrun_abs", s.overrun_abs),
      emergency_limit: dollars(fd, "emergency_limit", s.emergency_limit),
      gift_sponsor_at: dollars(fd, "gift_sponsor_at", s.gift_sponsor_at) || s.gift_sponsor_at,
      receipt_max_kb: Math.min(900, Math.max(100, parseInt(str(fd, "receipt_max_kb"), 10) || s.receipt_max_kb)),
      submit_mode: str(fd, "submit_mode") === "selected" ? "selected" : "everyone",
      subteams,
      updated_by: me.id, updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function saveMethod(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const name = str(fd, "name", 80);
    if (!name) return { error: "Name it." };
    const kind = str(fd, "kind");
    const sort = parseInt(str(fd, "sort"), 10);
    const row = {
      name,
      kind: ["card", "school_po", "check", "online", "in_kind", "other"].includes(kind) ? kind : "other",
      account_id: UUID.test(str(fd, "account_id")) ? str(fd, "account_id") : null,
      holder_ids: fd.getAll("holder_ids").map(String).filter((x) => UUID.test(x)),
      sort: Number.isFinite(sort) ? sort : 50,
      archived_at: fd.get("archived") === "on" ? new Date().toISOString() : null,
    };
    const { error } = id ? await sb.from("pur_methods").update(row).eq("id", id) : await sb.from("pur_methods").insert(row);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), message: id ? "Saved" : `Added ${name}` };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- student access

/** Turn Purchases on or off for one student. Leads, the Finance Lead and Business Mentors have grant_access. */
export async function setStudentAccess(userId: string, on: boolean): Promise<ActionState> {
  try {
    const { me } = await need("grant_access", "manage_permissions");
    const r = await writeStudentAccess("pur", me, userId, on);
    if (r.error) return { error: r.error };
    refresh();
    revalidatePath("/portal", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
