"use server";
import { after } from "next/server";
import { refresh, revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireLead } from "@/lib/auth";
import { requestOrigin } from "@/lib/site-origin";
import { USERNAME_RE } from "@/lib/username";
import { TEAM_STATS_TAG } from "@/lib/team-stats";
import { notifyAccountCreated } from "@/lib/recruiting-server";
import { recruitInviteEmail, sendPortalEmail } from "@/lib/portal-emails";
import {
  INQUIRY_PREFILL_COLS,
  applyPrefill,
  buildPrefill,
  onlyMissing,
  roleForKind,
  type PrefillInquiry,
} from "@/lib/recruit-prefill";

export interface RecruitState { ok?: string; error?: string }

type SB = Awaited<ReturnType<typeof createClient>>;

async function loadInquiry(sb: SB, id: string) {
  const { data } = await sb
    .from("recruiting_inquiries")
    .select(`${INQUIRY_PREFILL_COLS}, status, account_id, prefill_state`)
    .eq("id", id)
    .maybeSingle();
  return data as (PrefillInquiry & { status: string; account_id: string | null; prefill_state: string | null }) | null;
}

function done() {
  revalidatePath("/portal/recruiting");
  refresh();
}

/** Lead: make the portal account for a recruit, fill in their profile from the form and email them. */
export async function createAccountFromInquiry(_prev: RecruitState, fd: FormData): Promise<RecruitState> {
  const me = await requireLead("/portal/recruiting");
  const sb = await createClient();
  const inq = await loadInquiry(sb, String(fd.get("id") ?? ""));
  if (!inq) return { error: "That submission is gone. Reload the page." };
  if (inq.account_id) return { error: "This submission already has an account." };
  const role = roleForKind(inq.kind);
  if (!role) return { error: "Only student and mentor submissions can become accounts." };

  const full_name = String(fd.get("full_name") ?? "").trim().slice(0, 120);
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const fill = fd.get("prefill") === "on";
  if (!full_name) return { error: "Add their name." };
  if (!USERNAME_RE.test(username)) return { error: "Username: 3 to 32 letters, numbers, dots, dashes or underscores." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "That email doesn't look right." };

  const admin = createAdminClient();
  const [{ data: taken }, { data: sameEmail }] = await Promise.all([
    admin.from("profiles").select("id").eq("username", username).maybeSingle(),
    admin.from("profiles").select("id, username").eq("email", email).maybeSingle(),
  ]);
  if (taken) return { error: `The username ${username} is taken. Pick another.` };
  if (sameEmail) return { error: `${email} already has an account (${sameEmail.username}). They can sign in and use Profile to fill it from this form.` };

  // Random password nobody sees: the welcome email has a "Choose my password" link.
  const password = crypto.randomUUID() + crypto.randomUUID();
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name, username, joining_as: role },
  });
  if (createErr || !created?.user) return { error: createErr?.message ?? "Could not create the account." };
  const id = created.user.id;

  const { error: upErr } = await admin.from("profiles").update({ full_name, username, role, status: "active" }).eq("id", id);
  if (upErr) return { error: upErr.message };

  // Fill the profile with the Lead's own session, so Profile → History says a Lead added it.
  let fillNote = "";
  if (fill) {
    const plan = await onlyMissing(sb, id, buildPrefill(inq, role, email));
    const err = await applyPrefill(sb, id, plan);
    fillNote = err ? ` Their profile couldn't be filled in (${err}); they can do it from Profile.` : " Their profile is filled in from the form.";
  }

  await admin
    .from("recruiting_inquiries")
    .update({
      account_id: id,
      invite_token: null,
      prefill_state: fill ? "used" : null,
      prefill_at: fill ? new Date().toISOString() : null,
      status: inq.status === "new" || inq.status === "contacted" ? "accepted" : inq.status,
      handled_by: me.id,
    })
    .eq("id", inq.id);

  const origin = await requestOrigin();
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "recovery",
    email,
    options: { redirectTo: `${origin}/portal/auth/reset` },
  });
  if (linkErr) console.error("[recruiting] set-password link failed", linkErr.message);
  const hashed = linkData?.properties?.hashed_token;
  const setPasswordUrl = hashed ? `${origin}/portal/auth/reset?token_hash=${encodeURIComponent(hashed)}&type=recovery` : null;
  after(() =>
    notifyAccountCreated({
      full_name,
      username,
      email,
      role: role === "mentor" ? "Mentor" : "Student",
      created_by: me.full_name || me.username,
      setPasswordUrl,
    }),
  );

  updateTag(TEAM_STATS_TAG);
  revalidatePath("/portal/admin");
  done();
  return { ok: `Account ${username} created and a welcome email sent to ${email}.${fillNote}` };
}

/** Lead: email the recruit a link to sign up with their form answers ready. */
export async function sendInquiryInvite(_prev: RecruitState, fd: FormData): Promise<RecruitState> {
  const me = await requireLead("/portal/recruiting");
  const sb = await createClient();
  const inq = await loadInquiry(sb, String(fd.get("id") ?? ""));
  if (!inq) return { error: "That submission is gone. Reload the page." };
  if (inq.account_id) return { error: "This submission already has an account." };
  if (!roleForKind(inq.kind)) return { error: "Only student and mentor submissions can be invited." };
  const email = String(inq.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "This submission has no usable email address." };

  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const { error } = await sb
    .from("recruiting_inquiries")
    .update({
      invite_token: token,
      invited_at: new Date().toISOString(),
      invited_by: me.id,
      status: inq.status === "new" ? "contacted" : inq.status,
      handled_by: me.id,
    })
    .eq("id", inq.id);
  if (error) return { error: error.message.includes("invite_token") ? "Run migration 0049_recruit_accounts.sql in Supabase first." : error.message };

  const origin = await requestOrigin();
  const m = recruitInviteEmail({
    name: inq.name || "",
    inviteUrl: `${origin}/portal/signup?invite=${token}`,
    invitedBy: me.full_name || "A team Lead",
  });
  after(() => sendPortalEmail(email, m.subject, m.html));
  done();
  return { ok: `Invite sent to ${email}.` };
}

/** Lead: fill a linked account's profile from the form now (only empty fields). */
export async function prefillFromInquiry(_prev: RecruitState, fd: FormData): Promise<RecruitState> {
  await requireLead("/portal/recruiting");
  const sb = await createClient();
  const inq = await loadInquiry(sb, String(fd.get("id") ?? ""));
  if (!inq?.account_id) return { error: "This submission isn't linked to an account yet." };
  const { data: acct } = await sb.from("profiles").select("role, email").eq("id", inq.account_id).maybeSingle();
  if (!acct) return { error: "That account no longer exists." };
  const plan = await onlyMissing(sb, inq.account_id, buildPrefill(inq, acct.role, acct.email));
  if (!plan.items.length && !plan.guardian) {
    await sb.from("recruiting_inquiries").update({ prefill_state: "used", prefill_at: new Date().toISOString() }).eq("id", inq.id);
    done();
    return { ok: "Their profile already has everything this form could fill in." };
  }
  const err = await applyPrefill(sb, inq.account_id, plan);
  if (err) return { error: err };
  await sb.from("recruiting_inquiries").update({ prefill_state: "used", prefill_at: new Date().toISOString() }).eq("id", inq.id);
  revalidatePath("/portal/roster");
  done();
  return { ok: `Filled in ${plan.items.length + (plan.guardian ? 1 : 0)} field(s) on their profile.` };
}

/** Lead: link a submission to an account that already exists (picked by username). */
export async function linkInquiryAccount(_prev: RecruitState, fd: FormData): Promise<RecruitState> {
  await requireLead("/portal/recruiting");
  const sb = await createClient();
  const id = String(fd.get("id") ?? "");
  const username = String(fd.get("username") ?? "").trim().toLowerCase().replace(/^@/, "");
  if (!username) return { error: "Type their username." };
  const { data: acct } = await sb.from("profiles").select("id").eq("username", username).maybeSingle();
  if (!acct) return { error: `No account with the username ${username}.` };
  const { error } = await sb.from("recruiting_inquiries").update({ account_id: acct.id, invite_token: null }).eq("id", id);
  if (error) return { error: error.message };
  done();
  return { ok: `Linked to ${username}. They'll be offered the form answers on their Profile.` };
}
