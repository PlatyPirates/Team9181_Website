"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireMember } from "@/lib/auth";
import { getFundingContext } from "@/lib/funding-server";
import { FUNDER_KINDS } from "@/lib/funding";
import { SPONSOR_TIERS } from "@/lib/sponsor-tiers";

export type ActionState = { error?: string; ok?: boolean; savedAt?: number };

const UUID = /^[0-9a-f-]{36}$/i;
const str = (fd: FormData, k: string, max = 4000) => String(fd.get(k) ?? "").trim().slice(0, max);
const opt = (fd: FormData, k: string, max = 4000) => str(fd, k, max) || null;
const urlOrNull = (v: string) => (!v ? null : /^https?:\/\//i.test(v) ? v : `https://${v}`);

async function base() {
  const me = await requireMember("/portal/sponsors/funders");
  const ctx = await getFundingContext(me);
  const sb = await createClient();
  return { me, ctx, sb };
}

function refresh(id?: string) {
  revalidatePath("/portal/sponsors", "layout");
  if (id) revalidatePath(`/portal/sponsors/funders/${id}`);
}

export async function createFunder(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  try {
    const { me, ctx, sb } = await base();
    if (!ctx.can("manage_funders") && !ctx.can("create")) return { error: "You don't have permission to add funders." };
    const name = str(fd, "name", 200);
    if (!name) return { error: "Type the organization's name." };
    const kind = FUNDER_KINDS.some((k) => k.key === str(fd, "kind")) ? str(fd, "kind") : "company";
    id = crypto.randomUUID();
    const { error } = await sb.from("funders").insert({ id, name, kind, website: urlOrNull(str(fd, "website", 300)), created_by: me.id, owner_id: me.id });
    if (error) return { error: error.code === "23505" ? "There's already a funder with that name." : error.message };
    refresh();
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't add the funder." };
  }
  redirect(`/portal/sponsors/funders/${id}`);
}

export async function saveFunder(funderId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { ctx, sb } = await base();
    const name = str(fd, "name", 200);
    if (!name) return { error: "Type the organization's name." };
    const tier = str(fd, "site_tier");
    const owner = str(fd, "owner_id");
    const patch: Record<string, unknown> = {
      name,
      kind: FUNDER_KINDS.some((k) => k.key === str(fd, "kind")) ? str(fd, "kind") : "company",
      website: urlOrNull(str(fd, "website", 300)),
      focus: opt(fd, "focus"),
      connection: opt(fd, "connection", 500),
      restrictions: opt(fd, "restrictions", 500),
      matching_program: fd.get("matching_program") === "on",
      matching_notes: opt(fd, "matching_notes", 1000),
      relationship: ["warm", "neutral", "cold"].includes(str(fd, "relationship")) ? str(fd, "relationship") : null,
    };
    if (ctx.can("manage_funders")) {
      patch.owner_id = UUID.test(owner) ? owner : null;
      patch.show_on_site = fd.get("show_on_site") === "on";
      patch.site_tier = SPONSOR_TIERS.some((t) => t.id === tier) ? tier : null;
      patch.site_name = opt(fd, "site_name", 200);
    }
    const { error } = await sb.from("funders").update(patch).eq("id", funderId);
    if (error) return { error: error.code === "23505" ? "There's already a funder with that name." : error.message };
    if (ctx.can("view_confidential") && ctx.can("manage_funders") && fd.has("private_notes")) {
      await sb.from("funder_private").upsert({ funder_id: funderId, notes: opt(fd, "private_notes"), updated_by: ctx.me.id, updated_at: new Date().toISOString() });
    }
    refresh(funderId);
    return { ok: true, savedAt: Date.now() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save." };
  }
}

export async function addContact(funderId: string, fd: FormData): Promise<void> {
  const { sb } = await base();
  const name = str(fd, "name", 200);
  if (!name) return;
  const preferred = str(fd, "preferred");
  await sb.from("funder_contacts").insert({
    funder_id: funderId, name, title: opt(fd, "title", 200), email: opt(fd, "email", 200), phone: opt(fd, "phone", 50),
    preferred: ["email", "phone", "text", "in_person"].includes(preferred) ? preferred : null,
    is_primary: fd.get("is_primary") === "on", notes: opt(fd, "notes", 1000),
  });
  refresh(funderId);
}

export async function deleteContact(funderId: string, id: string): Promise<void> {
  const { sb } = await base();
  await sb.from("funder_contacts").delete().eq("id", id).eq("funder_id", funderId);
  refresh(funderId);
}

export async function setFunderLogo(funderId: string, path: string | null): Promise<ActionState> {
  try {
    const { sb } = await base();
    if (path && (!path.startsWith(`funders/${funderId}/`) || path.includes(".."))) return { error: "Upload failed. Try again." };
    const { error } = await sb.from("funders").update({ logo_path: path }).eq("id", funderId);
    if (error) return { error: error.message };
    refresh(funderId);
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't save the logo." };
  }
}

export async function archiveFunder(funderId: string, archived: boolean): Promise<void> {
  const { ctx, sb } = await base();
  if (!ctx.can("manage_funders")) return;
  await sb.from("funders").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", funderId);
  refresh(funderId);
}
