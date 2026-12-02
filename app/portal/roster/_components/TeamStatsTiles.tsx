import { createClient } from "@/utils/supabase/server";
import { TEAM_STAT_INFO, TEAM_STAT_KEYS, type TeamStatRow } from "@/lib/team-stats";
import { card, chip, eyebrow, hintBox, muted } from "@/app/portal/calendar/styles";
import StatForm from "./StatForm";

/**
 * Student and mentor counts for the public home page. Everyone sees the
 * numbers; Leads also get the override and "show on website" controls.
 */
export default async function TeamStatsTiles({ isLead }: { isLead: boolean }) {
  const sb = await createClient();
  const [{ data: stats, error }, { data: counts }] = await Promise.all([
    sb.from("team_stats").select("key, override, show_public, updated_at"),
    sb.rpc("team_live_counts"),
  ]);

  if (error) {
    // Most likely migration 0013 hasn't been run yet.
    return isLead ? (
      <p className={hintBox}>
        Member count tiles need the <code>0013_team_stats.sql</code> migration. Run it in the Supabase SQL editor, then reload.
      </p>
    ) : null;
  }

  const byKey = new Map(((stats ?? []) as TeamStatRow[]).map((r) => [r.key, r]));
  const live = new Map(((counts ?? []) as { key: string; live: number }[]).map((c) => [c.key, c.live]));

  return (
    <section aria-label="Member counts" className="grid grid-cols-1 gap-5 md:grid-cols-2">
      {TEAM_STAT_KEYS.map((key) => {
        const info = TEAM_STAT_INFO[key];
        const row = byKey.get(key);
        const liveCount = live.get(key) ?? 0;
        const override = row?.override ?? null;
        const shown = override ?? liveCount;
        const isPublic = row?.show_public ?? false;
        return (
          <div key={key} className={`${card} p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className={eyebrow}>{info.title}</div>
                <div className="mt-1 font-display text-5xl font-extrabold tabular-nums text-[color:var(--p-text)]">{shown}</div>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <span
                  className={`${chip} ${
                    isPublic
                      ? "bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]"
                      : "bg-[color:var(--p-chip-bg)] text-[color:var(--p-chip-text)]"
                  }`}
                >
                  {isPublic ? "On website" : "Hidden"}
                </span>
                {override !== null && (
                  <span className={`${chip} bg-[color:var(--p-chip-bg)] text-[color:var(--p-chip-text)]`}>Override</span>
                )}
              </div>
            </div>
            <p className={`mt-2 text-sm ${muted}`}>
              {info.counts}: <span className="font-semibold tabular-nums text-[color:var(--p-text)]">{liveCount}</span>
              {override !== null && <> · showing override {override}</>}
            </p>
            {isLead && (
              <StatForm statKey={key} live={liveCount} override={override} showPublic={isPublic} publicLabel={info.publicLabel} />
            )}
          </div>
        );
      })}
    </section>
  );
}
