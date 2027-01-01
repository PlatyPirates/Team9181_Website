"use server";
import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getFundingContext } from "@/lib/funding-server";
import { FUNDING_PERMS, KINDS, ROLE_KEYS, seasonFor, type FundingPerm } from "@/lib/funding";
import { GIFT_SPONSORS_TAG } from "@/lib/gift-sponsors";
import { SPONSORS } from "@/lib/sponsors";
import { SPONSOR_LEVELS_TAG } from "@/lib/sponsor-tiers";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number; message?: string };

const str = (fd: FormData, k: string, max = 4000) => String(fd.get(k) ?? "").trim().slice(0, max);
const COLOR = /^#[0-9a-fA-F]{6}$/;
const isPerm = (p: string): p is FundingPerm => (FUNDING_PERMS as readonly string[]).includes(p);

async function need(perm: FundingPerm) {
  const me = await requireMember("/portal/sponsors/admin");
  const ctx = await getFundingContext(me);
  if (!ctx.can(perm)) throw new Error("You don't have permission to do that.");
  return { me, ctx, sb: await createClient() };
}

const err = (e: unknown) => ({ error: e instanceof Error ? e.message : "Couldn't save." });

// ---------------------------------------------------------------- permissions

export async function setRoleDefault(roleKey: string, perm: string, on: boolean): Promise<ActionState> {
  try {
    const { sb } = await need("manage_permissions");
    if (!ROLE_KEYS.some((r) => r.key === roleKey) || !isPerm(perm)) return { error: "Unknown role or permission." };
    const { error } = on
      ? await sb.from("funding_role_defaults").upsert({ role_key: roleKey, perm }, { ignoreDuplicates: true })
      : await sb.from("funding_role_defaults").delete().eq("role_key", roleKey).eq("perm", perm);
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** value: "role" removes the override, "on"/"off" sets one. */
export async function setOverride(userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null, note?: string | null): Promise<ActionState> {
  try {
    const { me, sb } = await need("manage_permissions");
    if (!isPerm(perm)) return { error: "Unknown permission." };
    const { error } = value === "role"
      ? await sb.from("funding_perm_overrides").delete().eq("user_id", userId).eq("perm", perm)
      : await sb.from("funding_perm_overrides").upsert({
          user_id: userId, perm, allow: value === "on", set_by: me.id, set_at: new Date().toISOString(),
          expires_on: expiresOn && /^\d{4}-\d{2}-\d{2}$/.test(expiresOn) ? expiresOn : null, note: note?.slice(0, 300) || null,
        });
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Publish a member who reached the sponsor amount on the public Sponsors page, or keep them off it. */
export async function decideGiftSponsor(userId: string, publish: boolean, name: string | null): Promise<ActionState> {
  try {
    const { sb } = await need("approve");
    const { error } = await sb.rpc("gift_sponsor_decide", { p_user: userId, p_publish: publish, p_name: name });
    if (error) return { error: error.message };
    updateTag(GIFT_SPONSORS_TAG);
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function decideRequest(id: string, approve: boolean): Promise<ActionState> {
  try {
    const { me, sb } = await need("approve");
    const { data: req } = await sb.from("funding_access_requests").select("*").eq("id", id).eq("status", "pending").maybeSingle();
    if (!req) return { error: "That request was already handled." };
    if (approve) {
      const perms: FundingPerm[] =
        req.level === "read" ? ["view"] : req.level === "contributor" ? ["view", "suggest", "comment", "edit_assigned"] : ["edit_assigned", "comment"];
      const { error } = await sb.from("funding_perm_overrides").upsert(
        perms.map((p) => ({ user_id: req.user_id, perm: p, allow: true, set_by: me.id, set_at: new Date().toISOString(), note: "Access request" })),
      );
      if (error) return { error: error.message };
      if (req.level === "item" && req.item_id) {
        await sb.from("funding_assignees").upsert({ item_id: req.item_id, user_id: req.user_id, role: "writer", added_by: me.id }, { onConflict: "item_id,user_id" });
      }
    }
    const { error } = await sb.from("funding_access_requests")
      .update({ status: approve ? "approved" : "declined", decided_by: me.id, decided_at: new Date().toISOString() }).eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- settings

export async function saveSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("settings");
    const month = parseInt(str(fd, "season_start_month"), 10);
    const goal = parseFloat(str(fd, "season_goal").replace(/[$,\s]/g, ""));
    const { error } = await sb.from("funding_settings").update({
      season_start_month: month >= 1 && month <= 12 ? month : 8,
      season_goal: Number.isFinite(goal) && goal > 0 ? goal : null,
      updated_by: me.id, updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

/** Show or hide the Admiral level on the public Sponsors pages and in this app. */
export async function saveSponsorLevels(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, sb } = await need("settings");
    const { error } = await sb.from("funding_settings").update({
      show_admiral: fd.get("show_admiral") === "on", updated_by: me.id, updated_at: new Date().toISOString(),
    }).eq("id", true);
    if (error) return { error: /show_admiral/.test(error.message) ? "Run migration 0121_sponsor_levels.sql in Supabase first." : error.message };
    updateTag(SPONSOR_LEVELS_TAG);
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return err(e);
  }
}

export async function saveStatus(fd: FormData): Promise<void> {
  const { sb } = await need("settings");
  const key = str(fd, "key", 40);
  const label = str(fd, "label", 60);
  const color = str(fd, "color");
  const sort = parseInt(str(fd, "sort"), 10);
  if (!key || !label) return;
  await sb.from("funding_statuses").update({
    label, ...(COLOR.test(color) ? { color } : {}), ...(Number.isFinite(sort) ? { sort } : {}),
  }).eq("key", key);
  revalidatePath("/portal/sponsors", "layout");
}

export async function addStatus(fd: FormData): Promise<void> {
  const { sb } = await need("settings");
  const label = str(fd, "label", 60);
  const grp = str(fd, "grp");
  const step = parseInt(str(fd, "step"), 10);
  const color = str(fd, "color");
  if (!label || !["pipeline", "progress", "waiting", "won", "closed"].includes(grp) || !(step >= 1 && step <= 8)) return;
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || `status_${Date.now()}`;
  const { data: last } = await sb.from("funding_statuses").select("sort").order("sort", { ascending: false }).limit(1);
  await sb.from("funding_statuses").insert({
    key, label, grp, step, color: COLOR.test(color) ? color : "#6b1e2a", sort: ((last?.[0]?.sort as number) ?? 0) + 10,
  });
  revalidatePath("/portal/sponsors", "layout");
}

export async function deleteStatus(key: string): Promise<ActionState> {
  try {
    const { sb } = await need("settings");
    const { count } = await sb.from("funding_items").select("id", { count: "exact", head: true }).eq("status", key);
    if (count) return { error: `${count} record${count === 1 ? " uses" : "s use"} this status. Move them first.` };
    const { error } = await sb.from("funding_statuses").delete().eq("key", key).eq("is_preset", false);
    if (error) return { error: error.message };
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function addTemplateStep(fd: FormData): Promise<void> {
  const { sb } = await need("settings");
  const kind = str(fd, "kind");
  const label = str(fd, "label", 300);
  if (!label || !KINDS.some((k) => k.key === kind)) return;
  const { data: last } = await sb.from("funding_task_templates").select("sort").eq("kind", kind).order("sort", { ascending: false }).limit(1);
  await sb.from("funding_task_templates").insert({ kind, label, sort: ((last?.[0]?.sort as number) ?? 0) + 10 });
  revalidatePath("/portal/sponsors/admin/settings");
}

export async function deleteTemplateStep(id: string): Promise<void> {
  const { sb } = await need("settings");
  await sb.from("funding_task_templates").delete().eq("id", id);
  revalidatePath("/portal/sponsors/admin/settings");
}

/** Creates a funder for each sponsor on the public site (lib/sponsors.ts), and optionally an "Awarded" record this season. */
export async function importWebsiteSponsors(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { me, ctx, sb } = await need("settings");
    const addItems = fd.get("add_items") === "on";
    const picked = String(fd.get("season") ?? "");
    const season = /^\d{4}-\d{2}$/.test(picked) ? picked : seasonFor(new Date(), ctx.settings.season_start_month);
    let funders = 0;
    let items = 0;
    for (const s of SPONSORS) {
      const name = s.name.trim();
      const { data: existing } = await sb.from("funders").select("id").ilike("name", name).maybeSingle();
      let id = existing?.id as string | undefined;
      if (!id) {
        id = crypto.randomUUID();
        const { error } = await sb.from("funders").insert({
          id, name, kind: "company", website: s.url ?? null, show_on_site: true, site_tier: s.tier, focus: s.blurb ?? null, created_by: me.id, owner_id: me.id,
        });
        if (error) return { error: `${name}: ${error.message}` };
        funders++;
      }
      if (addItems) {
        const { data: has } = await sb.from("funding_items").select("id").eq("funder_id", id).eq("season", season).limit(1);
        if (!has?.length) {
          const { error } = await sb.from("funding_items").insert({
            funder_id: id, kind: "sponsorship", title: `${season.replace("-", "–")} sponsorship`, season, status: "awarded",
            decision: "awarded", created_by: me.id,
          });
          if (error) return { error: `${name}: ${error.message}` };
          items++;
        }
      }
    }
    revalidatePath("/portal/sponsors", "layout");
    return { ok: true, savedAt: Date.now(), message: `Added ${funders} funder${funders === 1 ? "" : "s"}${addItems ? ` and ${items} awarded record${items === 1 ? "" : "s"}` : ""}.` };
  } catch (e) {
    return err(e);
  }
}
