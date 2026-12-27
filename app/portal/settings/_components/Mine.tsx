"use client";
import type { SeasonButton } from "@/components/PortalSeasonToggle";
import { Seg } from "@/components/portal/look";
import { setPortalSeason, setPortalTheme } from "@/lib/portal-theme-actions";
import type { PortalTheme } from "@/lib/portal-theme";
import { saveMyEventStyleForm } from "@/app/portal/calendar/actions";
import { setAuto, setHidden, setQuiet } from "@/app/portal/attendance/actions";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { SIZES, type Prefs, type Size } from "@/lib/dashboard";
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

/** team: a Lead has it on. While it's off, one line says so, because Find a setting leads here. */
export function AutoScanLines({ team, mine }: { team: boolean; mine: { in: boolean; out: boolean } }) {
  const s = useSaved(mine, (v) => setAuto(v.in, v.out));
  if (!team) return <Line label="Auto check-in and check-out" hint="Off for the team right now. A Lead can turn it on." />;
  return (
    <>
      <Line label="Auto check-in" hint={<>Scanning the QR code around the start of a meeting checks me in. <Mark msg={s.msg} /></>}>
        <Switch on={s.value.in} onChange={(v) => s.put({ ...s.value, in: v })} label="Auto check-in" />
      </Line>
      <Line label="Auto check-out" hint="Scanning it near the end checks me out. After the end, a scan always does.">
        <Switch on={s.value.out} onChange={(v) => s.put({ ...s.value, out: v })} label="Auto check-out" />
      </Line>
    </>
  );
}

/** Team Admins only. */
export function QuietLine({ quiet }: { quiet: boolean }) {
  const s = useSaved(quiet, setQuiet);
  return (
    <Line label="Keep my time entry requests quiet" hint={<>Nobody gets an email or phone alert about them. They still wait on the Requests page. Team Admin only. <Mark msg={s.msg} /></>}>
      <Switch on={s.value} onChange={s.put} label="Keep my time entry requests quiet" />
    </Line>
  );
}

/** The same choices as the dashboard's own buttons, saved straight to Supabase like they are. */
export function DashboardLines({ prefs }: { prefs: Prefs }) {
  const s = useSaved(prefs, async (p) => {
    try { await rpc("dash_prefs_save", { p }); return {}; } catch (e) { return { error: errMsg(e) }; }
  });
  const sizes = (Object.keys(SIZES) as Size[]).map((k) => ({ key: k, label: SIZES[k].name }));
  return (
    <>
      <Line label="Open first" hint={<>What you see after signing in. <Mark msg={s.msg} /></>}>
        <Seg label="Open first" active={s.value.open_first} onPick={(k) => s.put({ ...s.value, open_first: k as Prefs["open_first"] })} items={[{ key: "apps", label: "Apps" }, { key: "dash", label: "My Dashboard" }]} />
      </Line>
      <Line label="Grid size on phones"><Seg label="Grid size on phones" active={s.value.size_phone} onPick={(k) => s.put({ ...s.value, size_phone: k as Size })} items={sizes} /></Line>
      <Line label="Grid size on computers"><Seg label="Grid size on computers" active={s.value.size_wide} onPick={(k) => s.put({ ...s.value, size_wide: k as Size })} items={sizes} /></Line>
      <Line label="Timer sound" hint="Rings on a screen that has the dashboard open"><Switch on={s.value.sound} onChange={(sound) => s.put({ ...s.value, sound })} label="Timer sound" /></Line>
    </>
  );
}
