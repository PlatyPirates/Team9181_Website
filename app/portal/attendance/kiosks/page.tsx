import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getSettings, requireAtt } from "@/lib/attendance-server";
import { AttNav } from "../_components/nav";
import { PageHead, muted } from "../_components/ui";
import { KioskCard, NewKiosk, type KioskRow } from "./Kiosks";

export const metadata: Metadata = { title: "Kiosks · Attendance / Hours" };

export default async function KiosksPage() {
  const ctx = await requireAtt("/portal/attendance/kiosks", "run_kiosk");
  const sb = await createClient();
  const [{ data, error }, s] = await Promise.all([sb.rpc("att_kiosk_list"), getSettings(sb)]);
  const rows = (data ?? []) as KioskRow[];
  return (
    <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="ATT · Admin" title="Kiosks">
        A kiosk shows a QR code people scan with their phone, and everyone on deck with running timers.
      </PageHead>
      <AttNav active="kiosks" ctx={ctx} />
      {error && <p className="mt-3 text-sm text-[color:var(--p-error-text)]">{error.message}</p>}
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <NewKiosk />
        {rows.map((k) => <KioskCard key={k.id} k={k} teamMode={s.search_mode} />)}
      </div>
      {!rows.length && <p className={`mt-4 text-sm ${muted}`}>No kiosks yet.</p>}
    </main>
  );
}
