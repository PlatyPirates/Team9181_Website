"use client";
import ActionForm from "../../_components/ActionForm";
import { Field, inputCls } from "../../_components/ui";
import { importWebsiteSponsors, saveSettings, saveSponsorLevels } from "../actions";
import { MONTHS } from "@/lib/funding";

export function SettingsForm({ month, goal }: { month: number; goal: number | null }) {
  return (
    <ActionForm action={saveSettings} className="grid gap-4 sm:grid-cols-2">
      <Field label="Season starts in" hint="A season runs 12 months from the first of this month. FRC teams usually pick August.">
        <select name="season_start_month" className={inputCls} defaultValue={month}>
          {MONTHS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}
        </select>
      </Field>
      <Field label="Season funding goal" hint="Shown as a progress bar on the overview to people who can see amounts. Leave blank to hide it.">
        <input name="season_goal" className={inputCls} inputMode="decimal" defaultValue={goal ?? ""} placeholder="$30,000" />
      </Field>
    </ActionForm>
  );
}

export function LevelsForm({ showAdmiral }: { showAdmiral: boolean }) {
  return (
    <ActionForm action={saveSponsorLevels} className="grid gap-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="show_admiral" defaultChecked={showAdmiral} />
        Show the Admiral level ($10,000+)
      </label>
    </ActionForm>
  );
}

export function ImportForm({ seasons, defaultSeason }: { seasons: { value: string; label: string }[]; defaultSeason: string }) {
  return (
    <ActionForm action={importWebsiteSponsors} submitLabel="Import sponsors" className="grid gap-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="add_items" defaultChecked />
        Also add an &ldquo;Awarded&rdquo; sponsorship record for each one in the season below. You can fill in amounts and change the kind afterwards.
      </label>
      <Field label="Sponsor season" hint="The season these sponsors gave in. Running it again for another season adds that season's records too.">
        <select name="season" className={`${inputCls} max-w-xs`} defaultValue={defaultSeason}>
          {seasons.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </Field>
    </ActionForm>
  );
}
