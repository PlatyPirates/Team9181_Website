"use client";
import type { SeasonButton } from "@/components/PortalSeasonToggle";
import { Seg } from "@/components/portal/look";
import { setPortalSeason, setPortalTheme } from "@/lib/portal-theme-actions";
import type { PortalTheme } from "@/lib/portal-theme";
import { saveMyEventStyleForm } from "@/app/portal/calendar/actions";
import { setHidden } from "@/app/portal/attendance/actions";
import { Line, Mark, Switch, useSaved } from "./bits";

export function ThemeLine({ theme }: { theme: PortalTheme }) {
  const s = useSaved<string>(theme, async (t) => { await setPortalTheme(t); return {}; });
  return (
    <Line label="Theme" hint="On this browser. Same as the switch at the top of the page.">
      <Seg label="Portal theme" active={s.value} onPick={s.put} items={[{ key: "parchment", label: "Parchment" }, { key: "heritage", label: "Heritage" }, { key: "dark", label: "Dark" }]} />
    </Line>
  );
}

export function SeasonLine({ season }: { season: SeasonButton }) {
  const s = useSaved(season.on, async (on) => { await setPortalSeason(on ? season.key : null); return {}; });
  return (
    <Line label={`${season.label} decorations`} hint="Shows while the season is on">
      <Switch on={s.value} onChange={s.put} label={`${season.label} decorations`} />
    </Line>
  );
}

export function EventStyleLine({ mine, team }: { mine: "tint" | "solid" | null; team: "tint" | "solid" }) {
  const s = useSaved(mine ?? "", async (style) => {
    const fd = new FormData();
    fd.set("style", style);
    await saveMyEventStyleForm(fd);
    return {};
  });
  return (
    <Line label="Event style" hint={<>How events look on your calendar. The team default is {team === "solid" ? "solid" : "tint"}. <Mark msg={s.msg} /></>}>
      <Seg label="Event style" active={s.value} onPick={s.put} items={[{ key: "", label: "Team default" }, { key: "tint", label: "Tint" }, { key: "solid", label: "Solid" }]} />
    </Line>
  );
}

export function BoardLine({ hidden }: { hidden: boolean }) {
  const s = useSaved(hidden, setHidden);
  return (
    <Line label="Leave me off the leaderboard" hint={<Mark msg={s.msg} />}>
      <Switch on={s.value} onChange={s.put} label="Leave me off the leaderboard" />
    </Line>
  );
}
