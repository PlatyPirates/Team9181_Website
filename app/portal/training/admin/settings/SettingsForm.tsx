"use client";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { saveSettings } from "../../actions";
import { Field, inputCls } from "../../_components/ui";

const check = "mt-0.5 shrink-0";
const row = "flex items-start gap-2 text-sm text-[color:var(--p-text)]";
const hint = "block text-xs text-[color:var(--p-text-muted)]";

export default function SettingsForm({ uploadMb, badgeFrequent, dueFrequent }: { uploadMb: number; badgeFrequent: boolean; dueFrequent: boolean }) {
  return (
    <ActionForm action={saveSettings} className="grid gap-3 sm:grid-cols-2">
      <Field label="Largest upload (MB)" hint="Per image or file in a module, 1 to 50 MB. Put videos in the team Google Drive or on YouTube (Unlisted) and use the Video block.">
        <input name="upload_mb" type="number" min={1} max={50} defaultValue={uploadMb} required className={inputCls} />
      </Field>
      <fieldset className="col-span-full grid gap-2">
        <legend className="mb-1 font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Background alerts</legend>
        <p className={hint}>By default these go out once a day, a little after 4 PM Central. Checking more often uses more of the website&apos;s monthly server time.</p>
        <input type="hidden" name="jobs" value="1" />
        <label className={row}>
          <input type="checkbox" name="badge_alerts_frequent" defaultChecked={badgeFrequent} className={check} />
          <span>Check badge alerts more often
            <span className={hint}>&ldquo;Badge earned&rdquo; emails and pushes go out on every background run (see Team Calendar → Settings → Background schedule) instead of once a day.</span></span>
        </label>
        <label className={row}>
          <input type="checkbox" name="due_alerts_frequent" defaultChecked={dueFrequent} className={check} />
          <span>Check due and overdue alerts more often
            <span className={hint}>Due-soon / overdue alerts and the overdue digest to assigners are checked on every background run from 4 to 9 PM instead of once at 4 PM. Each person still gets each alert once.</span></span>
        </label>
      </fieldset>
    </ActionForm>
  );
}
