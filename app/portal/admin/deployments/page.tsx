import type { Metadata } from "next";
import Link from "next/link";
import { DateTime } from "luxon";
import { requireLead } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { CAL_TZ } from "@/lib/calendar/types";
import { currentEnv, currentTag } from "@/lib/deployments";
import CopyField from "../../calendar/settings/CopyField";
import { card, chip, hintBox, muted } from "../../calendar/styles";

export const metadata: Metadata = { title: "Deployments · Admin" };

interface Deployment { id: number; tag: string; title: string | null; built_at: string | null; live_at: string }

const when = (iso: string) => DateTime.fromISO(iso).setZone(CAL_TZ).toFormat("ccc, LLL d yyyy, h:mm a");
/** main-<40-character commit> → main-1a2b3c4 */
const short = (tag: string) => tag.replace(/([0-9a-f]{7})[0-9a-f]{33}$/, "$1");

function List({ rows, running, rollback }: { rows: Deployment[]; running: string | null; rollback?: boolean }) {
  if (!rows.length) return <p className={`mt-3 text-sm ${muted}`}>Nothing recorded yet.</p>;
  return (
    <ul className="mt-3 divide-y divide-[color:var(--p-border)]">
      {rows.map((d, i) => {
        const current = i === 0;
        return (
          <li key={d.id} className="grid gap-3 py-4 text-sm lg:grid-cols-[1fr_minmax(0,460px)] lg:items-center">
            <div>
              <p className="font-semibold text-[color:var(--p-text)]">
                {d.title || short(d.tag)}
                {current && <span className={`${chip} ml-2 bg-green-700 text-white`}>{running === d.tag ? "Running now" : "Latest"}</span>}
              </p>
              <p className={`mt-1 ${muted}`}>
                Started {when(d.live_at)}. {d.built_at && <>Built {when(d.built_at)}. </>}
                <span className="font-mono text-xs">{short(d.tag)}</span>
              </p>
            </div>
            {rollback && !current && d.tag !== rows[0]!.tag && <CopyField label={`Rollback line ${d.id}`} value={`IMAGE_TAG=${d.tag}`} hideLabel />}
          </li>
        );
      })}
    </ul>
  );
}

/** Lead-only: which website versions ran on the NAS, and the line that brings an old one back (migration 0046). */
export default async function DeploymentsPage() {
  await requireLead("/portal/admin/deployments");
  const sb = await createClient();
  const load = (env: string, n: number) =>
    sb.from("site_deployments").select("id, tag, title, built_at, live_at").eq("env", env).order("id", { ascending: false }).limit(n);
  const [live, preview] = await Promise.all([load("live", 20), load("preview", 5)]);
  const running = (env: string) => (currentEnv() === env ? currentTag() : null);
  return (
    <main className="mx-auto max-w-[1200px] px-6 py-10">
      <Link href="/portal/admin" className="font-mono text-xs uppercase tracking-[0.14em] text-[color:var(--p-accent)] no-underline">← Admin</Link>
      <h1 className="mt-1 font-display text-4xl font-extrabold text-[color:var(--p-text)]">Deployments</h1>
      <p className="mt-3 max-w-3xl text-[color:var(--p-text-muted)]">
        Every version of the website that has run on the NAS. A restart on the same version isn&apos;t listed again.
      </p>
      {live.error ? (
        <p className={`mt-8 ${hintBox}`}>Run migration 0046_site_deployments.sql in Supabase to turn this on.</p>
      ) : (
        <div className="mt-8 grid gap-6">
          <section className={`${card} p-5`}>
            <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Go back to an older version</h2>
            <ol className="mt-3 grid list-decimal gap-1 pl-5 text-sm text-[color:var(--p-text)]">
              <li>Copy the line next to the version you want from the live site list.</li>
              <li>On the NAS, open the .env file next to docker-compose.yml and replace its IMAGE_TAG line.</li>
              <li>Redeploy the team9181 project.</li>
              <li>Once the problem is fixed, set it back to IMAGE_TAG=main and redeploy.</li>
            </ol>
            <p className={`mt-3 text-sm ${muted}`}>This changes the website only. Database changes and anything people saved stay as they are.</p>
          </section>
          <section className={`${card} p-5`}>
            <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Live site</h2>
            <List rows={(live.data ?? []) as Deployment[]} running={running("live")} rollback />
          </section>
          <section className={`${card} p-5`}>
            <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Preview</h2>
            <List rows={(preview.data ?? []) as Deployment[]} running={running("preview")} />
          </section>
        </div>
      )}
    </main>
  );
}
