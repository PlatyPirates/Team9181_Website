import type { Metadata } from "next";
import Link from "next/link";
import { pendingRequests, requireFin } from "@/lib/finance-server";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import FinanceSettings from "./Sections";
import { FinNav, PageHead, linkCls } from "../../_components/ui";

export const metadata: Metadata = { title: "Settings · Finances" };

export default async function Settings() {
  const ctx = await requireFin("/portal/finances/admin/settings", ["settings", "manage_budget"]);
  const pending = await pendingRequests(ctx);
  return (
    <main className="mx-auto max-w-[1400px] px-6 py-10">
      <PageHead eyebrowText="FIN · Admin" title="Settings" actions={<AllSettingsLink app="finances" />}>
        Accounts, restricted funds and categories. Season dates follow <Link className={linkCls} href="/portal/sponsors/admin/settings">Grants &amp; Sponsors settings</Link>.
      </PageHead>
      <FinNav active="settings" can={ctx.can} pending={pending} />
      <FinanceSettings ctx={ctx} />
    </main>
  );
}
