"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { writeStudentAccess } from "@/lib/app-access";
import { getFinContext } from "@/lib/finance-server";
import { FIN_PERMS, parseAmount, type FinPerm } from "@/lib/finance";
import { ROLE_KEYS } from "@/lib/funding";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const str = (fd: FormData, k: string, max = 400) => String(fd.get(k) ?? "").trim().slice(0, max);
const isPerm = (p: string): p is FinPerm => (FIN_PERMS as readonly string[]).includes(p);
const err = (e: unknown) => ({ error: (e instanceof Error ? e.message : "Couldn't save.").replace(/^.*?ERROR:\s*/, "") });

async function need(...perms: FinPerm[]) {
  const me = await requireMember("/portal/finances/admin");
  const ctx = await getFinContext(me);
  if (!perms.some((p) => ctx.can(p))) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}
const refresh = () => revalidatePath("/portal/finances", "layout");

// ---------------------------------------------------------------- permissions

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("manage_permissions");
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("fin_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("fin_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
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
      ? await sb.from("fin_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("fin_perm_overrides").upsert({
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

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("settings");
    const share = parseFloat(str(fd, "sankey_min_share"));
    const { error } = await sb.from("fin_settings").update({
      treasurer_id: UUID.test(str(fd, "treasurer_id")) ? str(fd, "treasurer_id") : null,
      sankey_min_share: Number.isFinite(share) && share >= 0 && share < 50 ? share / 100 : 0.02,
      updated_by: me.id, updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- accounts

export async function saveAccount(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const name = str(fd, "name", 120);
    if (!name) return { error: "Name the account." };
    const kind = str(fd, "kind");
    const opening = parseAmount(str(fd, "opening_balance", 40)) ?? 0;
    const od = str(fd, "opening_date");
    const rec = str(fd, "reconciled_through");
    const row = {
      name, kind: ["bank", "school", "online", "cash", "other"].includes(kind) ? kind : "bank",
      opening_balance: opening, opening_date: YMD.test(od) ? od : null, reconciled_through: YMD.test(rec) ? rec : null,
      archived_at: fd.get("archived") === "on" ? new Date().toISOString() : null,
    };
    const { error } = id ? await sb.from("fin_accounts").update(row).eq("id", id) : await sb.from("fin_accounts").insert(row);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- funds

export async function saveFund(id: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("settings", "record");
    const name = str(fd, "name", 120);
    const season = str(fd, "season");
    if (!name) return { error: "Name the fund." };
    if (!/^\d{4}-\d{2}$/.test(season)) return { error: "Pick a season." };
    const by = str(fd, "spend_by");
    const row = {
      name, season, restricted: true, spend_by: YMD.test(by) ? by : null, notes: str(fd, "notes", 1000) || null,
      allowed_category_ids: fd.getAll("allowed").map(String).filter((v) => UUID.test(v)),
      archived_at: fd.get("archived") === "on" ? new Date().toISOString() : null,
    };
    const { error } = id ? await sb.from("fin_funds").update(row).eq("id", id) : await sb.from("fin_funds").insert(row);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- categories

export async function addCategory(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { ctx, sb } = await need("manage_budget", "settings");
    const label = str(fd, "label", 80);
    const parent = str(fd, "parent_id");
    const direction = str(fd, "direction") === "in" ? "in" : "out";
    if (!label) return { error: "Name the category." };
    const p = UUID.test(parent) ? ctx.tree.byId.get(parent) : undefined;
    if (p && ctx.tree.depth(p.id) >= 3) return { error: "Categories go three levels deep at most." };
    const siblings = ctx.tree.children(p?.id ?? null, true).filter((c) => c.direction === (p?.direction ?? direction));
    if (siblings.some((s) => s.label.toLowerCase() === label.toLowerCase())) return { error: `There's already a “${label}” there.` };
    const color = str(fd, "color");
    const { error } = await sb.from("fin_categories").insert({
      label, direction: p?.direction ?? direction, parent_id: p?.id ?? null,
      color: COLOR.test(color) ? color : p ? ctx.tree.root(p.id)?.color ?? "#6b7280" : "#6b7280",
      sort: (siblings.filter((s) => !s.key?.endsWith("_uncat")).reduce((m, s) => Math.max(m, s.sort), 0) || 0) + 10,
    });
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now(), message: `Added “${label}”` };
  } catch (e) {
    return err(e);
  }
}

export async function updateCategory(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { sb } = await need("manage_budget", "settings");
    const label = str(fd, "label", 80);
    if (!label) return { error: "Name the category." };
    const color = str(fd, "color");
    const sort = parseInt(str(fd, "sort"), 10);
    const { error } = await sb.from("fin_categories").update({
      label, ...(COLOR.test(color) ? { color } : {}), ...(Number.isFinite(sort) ? { sort } : {}),
    }).eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function archiveCategory(id: string, archived: boolean): Promise<ActionState> {
  try {
    const { ctx, sb } = await need("manage_budget", "settings");
    const c = ctx.tree.byId.get(id);
    if (!c) return { error: "Not found." };
    if (c.is_system || c.key?.endsWith("_uncat")) return { error: "This one is built in and can't be archived." };
    const ids = ctx.tree.subtree(id);
    const { error } = await sb.from("fin_categories").update({ archived_at: archived ? new Date().toISOString() : null }).in("id", ids);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function deleteCategory(id: string): Promise<ActionState> {
  try {
    const { ctx, sb } = await need("manage_budget", "settings");
    const c = ctx.tree.byId.get(id);
    if (!c) return { error: "Not found." };
    if (c.key) return { error: "Built-in categories can be archived but not deleted." };
    if (ctx.tree.children(id, true).length) return { error: "Delete or move what's under it first." };
    const [{ count: e }, { count: i }] = await Promise.all([
      sb.from("fin_expenses").select("id", { count: "exact", head: true }).eq("category_id", id),
      sb.from("fin_income").select("id", { count: "exact", head: true }).eq("category_id", id),
    ]);
    if ((e ?? 0) + (i ?? 0) > 0) return { error: `${(e ?? 0) + (i ?? 0)} ledger rows use it. Archive it instead, or move them first.` };
    const { error } = await sb.from("fin_categories").delete().eq("id", id);
    if (error) return { error: error.message };
    refresh();
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- student access

/** Turn Finances on or off for one student. Leads, the Finance Lead and Business Mentors have grant_access. */
export async function setStudentAccess(userId: string, on: boolean): Promise<ActionState> {
  try {
    const { me } = await need("grant_access", "manage_permissions");
    const r = await writeStudentAccess("fin", me, userId, on);
    if (r.error) return { error: r.error };
    refresh();
    revalidatePath("/portal", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}
