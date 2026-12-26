"use client";
import { useState } from "react";
import type { Settings as S } from "@/lib/tasks";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { box, inputCls, solidBtn } from "./bits";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

export default function Settings() {
  return <TaskPage title="Settings" actions={<div className="flex flex-wrap items-center gap-2"><AdminNav /><AllSettingsLink app="tasks" /></div>}><SettingsForm /></TaskPage>;
}

/** The form alone, also shown in the Settings app. */
export function SettingsForm() {
  const { boot, can, run } = useTasks();
  const [s, setS] = useState<S>(boot.settings);
  const [state, setState] = useState<"" | "busy" | "saved">("");
  if (!can("settings")) return <ErrorBox>You can&apos;t change the settings. Ask a Lead.</ErrorBox>;
  const put = (p: Partial<S>) => { setS((x) => ({ ...x, ...p })); setState(""); };
  const hour = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`;
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setState("busy"); setState((await run("tsk_save_settings", { p: s })) === undefined ? "" : "saved"); }} className={`${box} grid max-w-2xl gap-5 p-5 text-sm`}>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={s.review_subteam} onChange={(e) => put({ review_subteam: e.target.checked })} /><span><b className="block">New sub-team boards check work before it&apos;s done</b>For the boards made each season. Change one board under its ⚙.</span></label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={s.review_project} onChange={(e) => put({ review_project: e.target.checked })} /><span><b className="block">New project boards check work too</b>Whoever makes the board can still pick.</span></label>
      <label className="grid gap-1.5"><b>Tell the people who run a board when a task is this many days late</b><input type="number" min={1} max={30} required value={s.late_days || ""} onChange={(e) => put({ late_days: Number(e.target.value) })} className={`${inputCls} !w-28`} /></label>
      <label className="grid gap-1.5"><b>Send due and late reminders after</b><select value={s.due_hour} onChange={(e) => put({ due_hour: Number(e.target.value) })} className={`${inputCls} !w-36`}>{Array.from({ length: 17 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{hour(h)}</option>)}</select></label>
      <label className="grid gap-1.5"><span><b className="block">Hold delete buttons for this many seconds</b>{boot.admin ? "Goes for everything that can be deleted in Tasks." : "Only the team admin can change this."}</span><input type="number" min={0.5} max={10} step={0.5} required disabled={!boot.admin} value={(s.hold_ms ?? 2000) / 1000 || ""} onChange={(e) => put({ hold_ms: Math.round(Number(e.target.value) * 1000) })} className={`${inputCls} !w-28 disabled:opacity-60`} /></label>
      <div className="flex items-center gap-3"><button disabled={state === "busy"} className={solidBtn}>{state === "busy" ? "Saving…" : "Save"}</button>{state === "saved" && <span role="status" className="font-semibold">✓ Saved</span>}</div>
    </form>
  );
}
