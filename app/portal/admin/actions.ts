"use server";
import { requestOrigin } from "@/lib/site-origin";
import { after } from "next/server";
import { notifyAccountCreated } from "@/lib/recruiting-server";
import { notifyApproved } from "@/lib/portal-emails";
import { refresh, revalidatePath, updateTag } from "next/cache";
import { TEAM_STATS_TAG } from "@/lib/team-stats";
import { queueGoogleSync } from "@/lib/calendar/google-sync";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireLead } from "@/lib/auth";
import { canDriveTeam, LEGACY_LEAD_TITLES, ROLE_FLAGS, ROLE_TREE, isValidSubRole } from "@/lib/roles";
import { SUBTEAMS } from "@/lib/profile";

type Role = "student" | "mentor" | "lead" | "parent";
type LeadTitle = "coach" | "team_admin";
type StudentTitle = "team_captain" | "subteam_lead";
type Status = "pending" | "active" | "disabled" | "declined";

async function assertLead() { await requireLead("/portal/admin"); }

export async function approveMember(formData: FormData) {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const sb = await createClient();
  // Only a pending account counts as newly approved (and gets the email).
  const { data: approved } = await sb
    .from("profiles")
    .update({ status: "active", declined_at: null, declined_by: null })
    .eq("id", id)
    .eq("status", "pending")
    .select("full_name, username, email");
  const who = approved?.[0];
  if (who) after(() => notifyApproved(who));
  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  refresh();
}

/** Decline a pending signup. It can't sign in, and is deleted for good after 30 days. */
export async function declineMember(formData: FormData) {
  const me = await requireLead("/portal/admin");
  const id = String(formData.get("id") ?? "");
  if (!id || id === me.id) return;
  const sb = await createClient();
  await sb
    .from("profiles")
    .update({ status: "declined", declined_at: new Date().toISOString(), declined_by: me.id })
    .eq("id", id)
    .eq("status", "pending");
  revalidatePath("/portal/admin");
  refresh();
}

/** Undo a decline: back to the pending list. */
export async function restoreDeclined(formData: FormData) {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const sb = await createClient();
  await sb
    .from("profiles")
    .update({ status: "pending", declined_at: null, declined_by: null })
    .eq("id", id)
    .eq("status", "declined");
  revalidatePath("/portal/admin");
  refresh();
}

const deleteFailed = (message: string) => {
  console.error("[admin] delete account failed", message);
  return { error: "Couldn't delete the account, so nothing was removed. If it keeps happening, check that migration 0093_delete_accounts.sql has been run in Supabase." };
};

/** Delete a declined account now instead of waiting for the 30-day clean-up. */
export async function deleteDeclined(id: string): Promise<{ error?: string }> {
  await assertLead();
  const admin = createAdminClient();
  // Only ever delete accounts that are actually declined.
  const { data: p } = await admin.from("profiles").select("status").eq("id", id).maybeSingle();
  if (p?.status !== "declined") return { error: "Only declined accounts can be deleted here. Reload the page to see the latest." };
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return deleteFailed(error.message);
  revalidatePath("/portal/admin");
  refresh();
  return {};
}

/**
 * Delete an approved account for good. It must be disabled first, so nobody is
 * deleted by one stray click on an active account.
 */
export async function deleteDisabled(id: string): Promise<{ error?: string }> {
  const me = await requireLead("/portal/admin");
  if (id === me.id) return { error: "You can't delete your own account." };
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("status").eq("id", id).maybeSingle();
  if (p?.status !== "disabled") return { error: "Disable the account first, then delete it." };
  const { error } = await admin.auth.admin.deleteUser(id);
  if (error) return deleteFailed(error.message);
  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  revalidatePath("/portal/roster");
  refresh();
  return {};
}

export interface RoleState { ok?: string; error?: string; at?: number }

export async function setRole(_prev: RoleState, formData: FormData): Promise<RoleState> {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  const role = String(formData.get("role") ?? "") as Role;
  const sub = String(formData.get("sub") ?? "");
  const entry = ROLE_TREE.find((r) => r.value === role);
  if (!id || !entry) return { error: "Pick a role.", at: Date.now() };

  const update: Record<string, string | boolean | null> = {
    role,
    lead_title: null,
    student_title: null,
    mentor_title: null,
    has_student: null,
    is_team_admin: false,
    is_alumni: false,
    is_drive_team: canDriveTeam(role) && formData.get("drive") === "on",
  };
  const flag = ROLE_FLAGS[role];
  if (flag) update[flag.field] = formData.get("flag") === "on";
  if (role === "parent") {
    if (sub !== "yes" && sub !== "no") return { error: "Pick yes or no.", at: Date.now() };
    update.has_student = sub === "yes";
  } else {
    const allowed = role === "lead" ? [...entry.options, ...LEGACY_LEAD_TITLES] : entry.options;
    if (!isValidSubRole(allowed, sub)) return { error: "Pick a valid option.", at: Date.now() };
    update[entry.field] = sub || null;
  }

  const sb = await createClient();
  const { error } = await sb.from("profiles").update(update).eq("id", id);
  if (error) return { error: error.message, at: Date.now() };
  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  refresh();
  return { ok: "Saved", at: Date.now() };
}

export async function setStatus(_prev: RoleState, formData: FormData): Promise<RoleState> {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as Status;
  if (!id || !["pending","active","disabled"].includes(status)) return { error: "Pick a status.", at: Date.now() };
  const sb = await createClient();
  const { data: before } = await sb.from("profiles").select("status, full_name, username, email").eq("id", id).maybeSingle();
  const { error } = await sb.from("profiles").update({ status, declined_at: null, declined_by: null }).eq("id", id);
  if (error) return { error: error.message, at: Date.now() };
  // Pending → Active is an approval: let them know they can sign in.
  if (before?.status === "pending" && status === "active") after(() => notifyApproved(before));
  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  return { ok: "Saved", at: Date.now() };
}

export async function setSubteams(_prev: RoleState, formData: FormData): Promise<RoleState> {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  const subteams = formData.getAll("subteams").map(String).filter((t) => (SUBTEAMS as readonly string[]).includes(t));
  if (!id) return { error: "Missing member.", at: Date.now() };
  const sb = await createClient();
  const { error } = await sb.from("profiles").update({ subteams }).eq("id", id);
  if (error) return { error: error.message, at: Date.now() };
  revalidatePath("/portal/admin");
  revalidatePath("/portal/roster");
  return { ok: "Saved", at: Date.now() };
}

export interface CreateState { error?: string; ok?: string }

export async function createAccount(_prev: CreateState, formData: FormData): Promise<CreateState> {
  const me = await requireLead("/portal/admin");
  const full_name = String(formData.get("full_name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "student") as Role;
  const lead_title = (String(formData.get("lead_title") ?? "") || null) as LeadTitle | null;
  const student_title = (String(formData.get("student_title") ?? "") || null) as StudentTitle | null;
  if (!full_name || !username || !email || !password) return { error: "Fill in every field." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const admin = createAdminClient();
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name, username },
  });
  if (createErr || !created?.user) return { error: createErr?.message ?? "Could not create user." };

  const { error: upErr } = await admin
    .from("profiles")
    .update({
      full_name, username, role,
      // The old "Team Admin" title is now the is_team_admin checkbox.
      lead_title: role === "lead" && lead_title !== "team_admin" ? lead_title : null,
      is_team_admin: role === "lead" && lead_title === "team_admin",
      student_title: role === "student" ? student_title : null,
      status: "active",
    })
    .eq("id", created.user.id);
  if (upErr) return { error: upErr.message };

  // A one-time "choose your password" link for the welcome email (no email is sent by this call).
  let setPasswordUrl: string | null = null;
  const origin = await requestOrigin();
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo: `${origin}/portal/auth/reset` },
  });
  if (linkErr) console.error("[admin] set-password link failed", linkErr.message);
  const hashed = linkData?.properties?.hashed_token;
  if (hashed) setPasswordUrl = `${origin}/portal/auth/reset?token_hash=${encodeURIComponent(hashed)}&type=recovery`;

  const roleName = role === "lead" ? "Lead" : role === "mentor" ? "Mentor" : role === "parent" ? "Parent" : "Student";
  after(() =>
    notifyAccountCreated({ full_name, username, email, role: roleName, created_by: me.full_name || me.username, setPasswordUrl }),
  );

  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  refresh();
  return { ok: `Account created for ${username}. A welcome email is on its way to ${email}.` };
}

export interface ResetState { ok?: string; error?: string; at?: number }

export async function sendPasswordReset(_prev: ResetState, formData: FormData): Promise<ResetState> {
  await assertLead();
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "This account has no email address.", at: Date.now() };
  const admin = createAdminClient();
  const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo: `${await requestOrigin()}/portal/auth/reset` });
  if (error) {
    console.error("[admin] reset email failed", error.message);
    const wait = /rate|seconds|too many/i.test(error.message);
    return {
      error: wait ? "Too many reset emails just now. Wait a minute and try again." : `Couldn't send the email: ${error.message}`,
      at: Date.now(),
    };
  }
  return { ok: `Password reset email sent to ${email}.`, at: Date.now() };
}

export async function linkGuardian(formData: FormData) {
  const me = await requireLead("/portal/admin");
  const parent_id = String(formData.get("parent_id") ?? "");
  const student_id = String(formData.get("student_id") ?? "");
  if (!parent_id || !student_id || parent_id === student_id) return;
  const sb = await createClient();
  await sb.from("guardian_links").upsert({ parent_id, student_id, created_by: me.id }, { onConflict: "parent_id,student_id", ignoreDuplicates: true });
  revalidatePath("/portal/admin");
  refresh();
  queueGoogleSync();
}

export async function unlinkGuardian(formData: FormData) {
  await assertLead();
  const parent_id = String(formData.get("parent_id") ?? "");
  const student_id = String(formData.get("student_id") ?? "");
  if (!parent_id || !student_id) return;
  const sb = await createClient();
  await sb.from("guardian_links").delete().eq("parent_id", parent_id).eq("student_id", student_id);
  revalidatePath("/portal/admin");
  refresh();
  queueGoogleSync();
}

/** Manually re-send the "you're approved" email to an active account (Admin → More). */
export async function sendApprovedEmail(_prev: ResetState, formData: FormData): Promise<ResetState> {
  await assertLead();
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "No account picked.", at: Date.now() };
  const sb = await createClient();
  const { data: p } = await sb.from("profiles").select("status, full_name, username, email").eq("id", id).maybeSingle();
  if (!p) return { error: "Couldn't find that account.", at: Date.now() };
  if (p.status !== "active") return { error: "Only active accounts can get the approved email.", at: Date.now() };
  if (!p.email) return { error: "This account has no email address.", at: Date.now() };
  if (!process.env.RESEND_API_KEY) return { error: "Email isn't set up (RESEND_API_KEY is missing).", at: Date.now() };
  await notifyApproved(p);
  return { ok: `"You're approved" email sent to ${p.email}.`, at: Date.now() };
}
