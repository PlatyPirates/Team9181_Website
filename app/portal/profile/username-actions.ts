"use server";
import { refresh, revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireMember, type Member } from "@/lib/auth";
import { USERNAME_HINT, USERNAME_RE, cleanUsername } from "@/lib/username";

export interface UsernameState {
  ok?: string;
  error?: string;
  savedAt?: number;
}

function revalidateAll() {
  revalidatePath("/portal/profile");
  revalidatePath("/portal/admin");
  revalidatePath("/portal/roster");
}

/** In use by another account, or waiting in another student's request. */
async function taken(name: string, exceptId: string): Promise<boolean> {
  const admin = createAdminClient();
  const [{ data: used }, { data: asked }] = await Promise.all([
    admin.from("profiles").select("id").eq("username", name).neq("id", exceptId).limit(1),
    admin.from("username_requests").select("id").eq("new_username", name).eq("status", "pending").neq("user_id", exceptId).limit(1),
  ]);
  return !!used?.length || !!asked?.length;
}

/** Live check while typing: is this username free to use? */
export async function checkUsername(raw: string): Promise<{ ok: boolean; message: string }> {
  const me = await requireMember("/portal/profile");
  const name = cleanUsername(raw);
  if (!name) return { ok: false, message: "" };
  if (!USERNAME_RE.test(name)) return { ok: false, message: USERNAME_HINT };
  if (name === me.username) return { ok: false, message: "That's already your username." };
  if (await taken(name, me.id)) return { ok: false, message: `@${name} is taken.` };
  return { ok: true, message: `@${name} is available.` };
}

/** Writes the new username with the service role (members can't edit it directly). */
async function applyUsername(userId: string, name: string): Promise<string | null> {
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ username: name }).eq("id", userId);
  if (error) return /duplicate|unique/i.test(error.message) ? "That username is taken." : error.message;
  return null;
}

/** Profile → Change username. Students send a request; everyone else changes it now. */
export async function changeUsername(_prev: UsernameState, fd: FormData): Promise<UsernameState> {
  const me = await requireMember("/portal/profile");
  const name = cleanUsername(String(fd.get("new_username") ?? ""));
  if (!USERNAME_RE.test(name)) return { error: `That username won't work. ${USERNAME_HINT}` };
  if (name === me.username) return { error: "That's already your username." };
  if (await taken(name, me.id)) return { error: "That username is taken. Try another." };

  if (me.role === "student") {
    const sb = await createClient();
    const { error } = await sb.from("username_requests").insert({ user_id: me.id, new_username: name });
    if (error) {
      if (/duplicate|unique/i.test(error.message)) return { error: "You already have a request waiting. Cancel it first to ask for a different name." };
      return { error: error.message };
    }
    revalidateAll();
    return { ok: `Request sent. Your username changes to @${name} once a parent or Lead approves it.`, savedAt: Date.now() };
  }

  const err = await applyUsername(me.id, name);
  if (err) return { error: err };
  revalidateAll();
  return { ok: `Done. Your username is now @${name}. Use it the next time you sign in.`, savedAt: Date.now() };
}

export async function withdrawUsernameRequest(fd: FormData): Promise<void> {
  const me = await requireMember("/portal/profile");
  const sb = await createClient();
  await sb.from("username_requests").delete().eq("id", String(fd.get("id") ?? "")).eq("user_id", me.id).eq("status", "pending");
  revalidateAll();
}

async function canDecide(me: Member, studentId: string): Promise<boolean> {
  if (me.role === "lead") return true;
  const sb = await createClient();
  const { data } = await sb.from("guardian_links").select("parent_id").eq("parent_id", me.id).eq("student_id", studentId).maybeSingle();
  return !!data;
}

/** A linked parent or a Lead approves or declines a student's username request. */
export async function decideUsernameRequest(fd: FormData): Promise<void> {
  const me = await requireMember("/portal/profile");
  const id = String(fd.get("id") ?? "");
  const decision = String(fd.get("decision") ?? "");
  const admin = createAdminClient();
  const { data: req } = await admin.from("username_requests").select("id, user_id, new_username, status").eq("id", id).maybeSingle();
  if (!req || req.status !== "pending" || req.user_id === me.id) return;
  if (!(await canDecide(me, req.user_id))) return;

  const decided = { decided_by: me.id, decided_at: new Date().toISOString() };
  if (decision === "approve") {
    // Someone may have claimed the name since the request was made.
    if (await taken(req.new_username, req.user_id)) {
      await admin.from("username_requests").update({ status: "declined", ...decided }).eq("id", id);
    } else if (!(await applyUsername(req.user_id, req.new_username))) {
      await admin.from("username_requests").update({ status: "approved", ...decided }).eq("id", id);
    }
  } else if (decision === "decline") {
    await admin.from("username_requests").update({ status: "declined", ...decided }).eq("id", id);
  }
  revalidateAll();
  refresh();
}
