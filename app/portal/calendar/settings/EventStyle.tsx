import { EVENT_STYLES } from "@/lib/calendar/types";
import { saveMyEventStyleForm, saveTeamEventStyleForm } from "../actions";
import { btnGhost, labelCls, muted } from "../styles";

type Style = "tint" | "solid";

/** How events look for me. On Calendar's settings page and in the Settings app. */
export function MyEventStyle({ mine, team }: { mine: Style | null; team: Style }) {
  return (
    <form action={saveMyEventStyleForm} className="grid gap-3 text-sm">
      <span className={labelCls}>My event style</span>
      <label className="flex items-center gap-2">
        <input type="radio" name="style" value="" defaultChecked={mine === null} />
        Team default ({EVENT_STYLES.find((x) => x.value === team)?.label})
      </label>
      {EVENT_STYLES.map((st) => (
        <label key={st.value} className="flex items-center gap-2">
          <input type="radio" name="style" value={st.value} defaultChecked={mine === st.value} />
          <StyleSample style={st.value} /> {st.label}
          <span className={`text-xs ${muted}`}>{st.hint}</span>
        </label>
      ))}
      <div>
        <button className={btnGhost}>Save my style</button>
      </div>
    </form>
  );
}

/** Leads only: what everyone who hasn't picked their own gets. */
export function TeamEventStyle({ team }: { team: Style }) {
  return (
    <form action={saveTeamEventStyleForm} className="grid gap-3 text-sm">
      <span className={labelCls}>Team default (coaches and team admins)</span>
      <p className={muted}>Used on the public calendar page and for every member who hasn&apos;t picked their own.</p>
      {EVENT_STYLES.map((st) => (
        <label key={st.value} className="flex items-center gap-2">
          <input type="radio" name="style" value={st.value} defaultChecked={team === st.value} />
          <StyleSample style={st.value} /> {st.label}
        </label>
      ))}
      <div>
        <button className={btnGhost}>Save team default</button>
      </div>
      <p className={`text-xs ${muted}`}>The public page switches within the Public calendar refresh time (Admin → Site &amp; server usage).</p>
    </form>
  );
}

/** A tiny example event in each style. */
function StyleSample({ style }: { style: "tint" | "solid" }) {
  const c = "#0f766e";
  return (
    <span
      aria-hidden
      className="inline-block w-24 truncate rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold"
      style={
        style === "solid"
          ? { background: c, color: "#fff" }
          : { background: `color-mix(in srgb, ${c} 16%, var(--p-surface, #fffdf8))`, borderLeft: `4px solid ${c}`, color: "var(--p-text)" }
      }
    >
      Build night
    </span>
  );
}
