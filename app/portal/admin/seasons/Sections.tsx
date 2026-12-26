import { formatWindow, inWindow, todayMonthDay } from "@/lib/portal-seasons";
import type { PortalTheme } from "@/lib/portal-theme";
import { getSeasons, type SeasonState } from "@/lib/portal-seasons-server";
import { btnGhost, card, errorBox, muted } from "../../calendar/styles";
import SavedMark from "../SavedMark";
import { saveSeasonForm } from "./actions";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const BASES: { theme: PortalTheme; label: string }[] = [
  { theme: "parchment", label: "Parchment" },
  { theme: "heritage", label: "Heritage" },
  { theme: "dark", label: "Dark" },
];
const select =
  "rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)]";

function DatePick({ name, value }: { name: string; value: string }) {
  const [m, d] = value.split("-").map(Number);
  return (
    <span className="inline-flex gap-1">
      <select name={`${name}_month`} defaultValue={m} aria-label={`${name === "start" ? "Start" : "End"} month`} className={select}>
        {MONTHS.map((label, i) => <option key={label} value={i + 1}>{label}</option>)}
      </select>
      <select name={`${name}_day`} defaultValue={d} aria-label={`${name === "start" ? "Start" : "End"} day`} className={select}>
        {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
    </span>
  );
}

/** Little color strip so Leads can see each version of the theme without turning it on. */
function Swatches({ season }: { season: SeasonState }) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
      {BASES.map(({ theme, label }) => {
        const t = season.palettes[theme].tokens;
        return (
          <div key={theme} className="min-w-0 rounded-lg border border-[color:var(--p-border)] p-2" style={{ background: t.bg, color: t.text }}>
            <div className="font-mono text-[0.62rem] uppercase tracking-[0.12em]" style={{ color: t.accent }}>With {label}</div>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="rounded px-2 py-0.5 text-xs" style={{ background: t.surface, color: season.palettes[theme].surfaceTokens?.text ?? t.text }}>Card</span>
              <span className="rounded px-2 py-0.5 text-xs font-bold" style={{ background: t["cta-bg"], color: t["cta-text"] }}>Button</span>
              <span className="rounded-full px-2 py-0.5 text-[0.62rem] font-semibold" style={{ background: t["chip-bg"], color: t["chip-text"] }}>Chip</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Which seasonal themes members can switch on, and when (migration 0051). Shown in Admin and in the Settings app, to Leads. */
export default async function SeasonSettings({ saved: { key, done, error }, back }: {
  saved: { key?: string; done?: string; error?: string }; /** Where Save comes back to. */ back: "admin" | "settings";
}) {
  const seasons = await getSeasons();
  const today = todayMonthDay();
  return (
    <>
      {error && !key && <p className={`mb-4 ${errorBox}`} role="alert">{error}</p>}
      <div className="grid grid-cols-1 gap-6">
        {seasons.map((s) => {
          const now = inWindow(today, s.start, s.end);
          const from = formatWindow(s.start, s.end).split(" – ")[0];
          const status = !s.enabled ? "Off: members don't see it." : now ? "In season now: members see the button." : `Members will see it from ${from}.`;
          const site = !s.publicEnabled ? "Not on the public website." : now ? "On the public website now." : `On the public website from ${from}.`;
          return (
            <section key={s.key} id={s.key} className={`${card} min-w-0 p-5`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 shrink-0 text-[color:var(--p-accent)]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: s.icon }} />
                <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">{s.label}</h2>
                <span className={`text-xs ${now && s.enabled ? "font-semibold text-[color:var(--p-accent)]" : muted}`}>{status}</span>
                <span className={`text-xs ${now && s.publicEnabled ? "font-semibold text-[color:var(--p-accent)]" : muted}`}>{site}</span>
              </div>
              <Swatches season={s} />
              <form action={saveSeasonForm} className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
                <input type="hidden" name="key" value={s.key} />
                <input type="hidden" name="back" value={back} />
                <label className="flex items-center gap-2 font-semibold text-[color:var(--p-text)]">
                  <input type="checkbox" name="enabled" defaultChecked={s.enabled} className="size-4" />
                  Members can use it
                </label>
                <label className="flex items-center gap-2 font-semibold text-[color:var(--p-text)]">
                  <input type="checkbox" name="public_enabled" defaultChecked={s.publicEnabled} className="size-4" />
                  Show on the public website
                </label>
                <span className="flex flex-wrap items-center gap-2 text-[color:var(--p-text)]">
                  From <DatePick name="start" value={s.start} /> to <DatePick name="end" value={s.end} />
                </span>
                <button className={`${btnGhost} w-full sm:w-auto`}>Save</button>
                <SavedMark show={key === s.key && done === "saved"} error={key === s.key ? error : undefined} />
              </form>
              <p className={`mt-2 text-xs ${muted}`}>
                Dates are counted in Central time and repeat every year. Usual dates: {formatWindow(s.defaultStart, s.defaultEnd)}.
              </p>
            </section>
          );
        })}
      </div>
    </>
  );
}
