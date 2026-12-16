"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";

const PATH = "/portal/admin/uptime";

export async function saveMonitorForm(formData: FormData): Promise<void> {
  await requireLead(PATH);
  const sb = await createClient();
  const { error } = await sb.rpc("set_site_monitor", {
    p_enabled: formData.get("enabled") === "on",
    p_alerts: formData.get("alerts") === "on",
  });
  revalidatePath(PATH);
  redirect(`${PATH}?${error ? `error=${encodeURIComponent(error.message)}` : "done=saved"}`);
}

export async function testAlertForm(): Promise<void> {
  await requireLead(PATH);
  const sb = await createClient();
  const { error } = await sb.rpc("test_site_monitor_email");
  revalidatePath(PATH);
  redirect(`${PATH}?${error ? `error=${encodeURIComponent(error.message)}` : "done=test"}`);
}
