import "server-only";
import { redirect } from "next/navigation";
import { requireMember, type Member } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";

/** Team Admins, and Leads one of them picked. */
export async function seesHistory(): Promise<boolean> {
  return (await (await createClient()).rpc("cred_sees_history")).data === true;
}

/** Leads, and anyone who was given an account. The database checks again for every password (0109_team_credentials.sql). */
export async function requireCreds(path: string): Promise<Member> {
  const m = await requireMember(path);
  const { data } = await (await createClient()).rpc("cred_open");
  if (data !== true) redirect("/portal");
  return m;
}
