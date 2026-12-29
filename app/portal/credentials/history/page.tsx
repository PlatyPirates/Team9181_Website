import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireCreds, seesHistory } from "../access";
import { CredsShell } from "../_components/shell";
import { History } from "../_components/History";
import { HistoryPeople } from "../_components/HistoryPeople";

export const metadata: Metadata = { title: "Team Credentials history" };

export default async function CredentialsHistoryPage() {
  await requireCreds("/portal/credentials/history");
  if (!(await seesHistory())) redirect("/portal/credentials");
  const { data: admin } = await (await createClient()).rpc("is_team_admin");
  return (
    <CredsShell active="history" history title="History" sub="Every time someone opened, copied, changed or shared something.">
      {admin === true && <HistoryPeople />}
      <History />
    </CredsShell>
  );
}
