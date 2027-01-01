import { createClient } from "@/utils/supabase/server";
import type { FundingContext } from "@/lib/funding-server";
import { GROUPS, KINDS, STEPS, prevSeason, seasonChoices, seasonLabel } from "@/lib/funding";
import { addStatus, addTemplateStep, deleteStatus, deleteTemplateStep, saveStatus } from "../actions";
import { ImportForm, LevelsForm, SettingsForm } from "./forms";
import { ActButton } from "../../items/[id]/client";
import { btnSmall, faint, inputBase, muted, panel, sectionTitle } from "../../_components/ui";

/** The settings themselves, shown on this app's Settings page and in the Settings app. The caller checks who may open it. */
export default async function SponsorSettings({ ctx }: { ctx: FundingContext }) {
  const sb = await createClient();
  const [{ data: templates }, { data: levels }] = await Promise.all([
    sb.from("funding_task_templates").select("id, kind, label, sort").order("sort"),
    sb.from("funding_settings").select("show_admiral").maybeSingle(), // null until 0121 is run
  ]);
  const showAdmiral = levels?.show_admiral === true;
  return (
    <>
      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Season and goal</h2>
        <p className={`mt-1 text-sm ${muted}`}>Right now it&apos;s the {seasonLabel(ctx.currentSeason)} season.</p>
        <div className="mt-3"><SettingsForm month={ctx.settings.season_start_month} goal={ctx.settings.season_goal} /></div>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Sponsor levels</h2>
        <p className={`mt-1 text-sm ${muted}`}>
          With Admiral off, Flagship is the top level, for $5,000 and up. With it on, Admiral is $10,000 and up, and Flagship is $5,000–$9,999. This changes the public Sponsors pages, the one-pager PDF and this app.
        </p>
        <div className="mt-3"><LevelsForm showAdmiral={showAdmiral} /></div>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Statuses</h2>
        <p className={`mt-1 text-sm ${muted}`}>Rename or recolor them. The built-in ones can&apos;t be deleted because the step bar and decisions rely on them.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className={`border-b border-[color:var(--p-border)] text-left font-mono text-[0.62rem] uppercase tracking-[0.1em] ${faint}`}>
                <th className="py-1 font-normal">Name</th><th className="py-1 font-normal">Block</th><th className="py-1 font-normal">Step</th><th className="py-1 font-normal">Color · order</th><th />
              </tr>
            </thead>
            <tbody>
              {ctx.statuses.map((s) => (
                <tr key={s.key} className="border-b border-[color:var(--p-border)] last:border-0">
                  <td className="py-1.5" colSpan={4}>
                    <form action={saveStatus} className="grid grid-cols-[minmax(160px,1.5fr)_1fr_1fr_auto] items-center gap-2">
                      <input type="hidden" name="key" value={s.key} />
                      <input name="label" defaultValue={s.label} className={inputBase} aria-label="Name" />
                      <span className={muted}>{GROUPS.find((g) => g.key === s.grp)?.label}</span>
                      <span className={muted}>{STEPS[s.step - 1]}</span>
                      <span className="flex items-center gap-2">
                        <input type="color" name="color" defaultValue={s.color} aria-label="Color" className="h-7 w-9 rounded border border-[color:var(--p-border)]" />
                        <input type="number" name="sort" defaultValue={s.sort} className={`${inputBase} w-16`} aria-label="Order" />
                        <button className={btnSmall}>Save</button>
                      </span>
                    </form>
                  </td>
                  <td className="py-1.5 pl-2 text-right">
                    {!s.is_preset && <ActButton action={deleteStatus.bind(null, s.key)} className={btnSmall}>Delete</ActButton>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form action={addStatus} className="mt-3 flex flex-wrap items-center gap-2 border-t border-[color:var(--p-border)] pt-3">
          <input name="label" className={inputBase} placeholder="New status name" aria-label="New status name" required />
          <select name="grp" className={inputBase} aria-label="Block" defaultValue="progress">
            {GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
          </select>
          <select name="step" className={inputBase} aria-label="Step" defaultValue="3">
            {STEPS.map((s, k) => <option key={s} value={k + 1}>{s}</option>)}
          </select>
          <input type="color" name="color" defaultValue="#6b1e2a" aria-label="Color" className="h-8 w-10 rounded border border-[color:var(--p-border)]" />
          <button className={btnSmall}>Add status</button>
        </form>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Checklist templates</h2>
        <p className={`mt-1 text-sm ${muted}`}>New records start with the steps for their kind. Existing records keep their own checklist.</p>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          {KINDS.map((k) => (
            <div key={k.key} className="rounded-lg border border-[color:var(--p-border)] p-3">
              <h3 className="font-display text-[color:var(--p-text)] font-bold">{k.label}</h3>
              <ol className="mt-2 flex flex-col gap-1 text-sm">
                {(templates ?? []).filter((t) => t.kind === k.key).map((t) => (
                  <li key={t.id as string} className="flex items-center gap-2">
                    <span className="flex-1">{t.label as string}</span>
                    <form action={deleteTemplateStep.bind(null, t.id as string)}><button className={`text-xs ${faint} hover:text-[color:var(--p-accent)]`} aria-label="Remove step">×</button></form>
                  </li>
                ))}
              </ol>
              <form action={addTemplateStep} className="mt-2 flex gap-2">
                <input type="hidden" name="kind" value={k.key} />
                <input name="label" className={`${inputBase} flex-1`} placeholder="Add a step" aria-label={`Add a ${k.label} step`} required />
                <button className={btnSmall}>Add</button>
              </form>
            </div>
          ))}
        </div>
      </section>

      <section className={`${panel} mt-6`}>
        <h2 className={sectionTitle}>Import the website&apos;s sponsors</h2>
        <p className={`mt-1 text-sm ${muted}`}>
          Creates a funder for each sponsor listed on the public Sponsors page (lib/sponsors.ts), with its tier and blurb. Funders that already exist are skipped, and so are records that already exist for that season.
        </p>
        <div className="mt-3"><ImportForm seasons={seasonChoices(ctx.currentSeason).map((s) => ({ value: s, label: `${seasonLabel(s)}${s === ctx.currentSeason ? " (this season)" : ""}` }))} defaultSeason={prevSeason(ctx.currentSeason)} /></div>
      </section>
    </>
  );
}
