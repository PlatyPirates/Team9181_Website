import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";

/** How long an emailed Join Us invite link works. */
export const INVITE_DAYS = 30;

export interface Invite {
  id: string;
  name: string;
  email: string;
  joiningAs: "student" | "mentor";
}

/** A still-valid invite from a Join Us submission, or null. */
export async function loadInvite(token: string): Promise<Invite | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const since = new Date(Date.now() - INVITE_DAYS * 86400_000).toISOString();
  const { data } = await createAdminClient()
    .from("recruiting_inquiries")
    .select("id, name, email, kind")
    .eq("invite_token", token)
    .is("account_id", null)
    .gte("invited_at", since)
    .maybeSingle();
  if (!data || (data.kind !== "student" && data.kind !== "mentor")) return null;
  return { id: data.id, name: data.name ?? "", email: (data.email ?? "").toLowerCase(), joiningAs: data.kind };
}

/**
 * After someone signs up from an invite: link the new account to the form, and
 * pre-approve it when they kept the invited email (a Lead already chose to invite them).
 * Returns true when the account was approved.
 */
export async function claimInvite(token: string, userId: string, signupEmail: string): Promise<boolean> {
  const invite = await loadInvite(token);
  if (!invite) return false;
  const admin = createAdminClient();
  const { data } = await admin
    .from("recruiting_inquiries")
    .update({ account_id: userId, invite_token: null, status: "accepted" })
    .eq("id", invite.id)
    .is("account_id", null)
    .select("id");
  if (!data?.length) return false;
  if (invite.email !== signupEmail.toLowerCase()) return false;
  const { error } = await admin.from("profiles").update({ status: "active" }).eq("id", userId).eq("status", "pending");
  if (error) console.error("[invite] approve failed", error.message);
  return !error;
}
