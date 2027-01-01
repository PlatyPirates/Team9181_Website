"use client";
// Finished lists, the buildspace screens, and the settings.
import { useState } from "react";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { dayOf, stamp, type Card, type Screen, type Settings as S } from "@/lib/checklists";
import { rpc, useData } from "@/lib/checklists-client";
import { Check, Confirm, Empty, Loading, RULE_TEXT, RULE_TITLE, Sheet, bigBtn, box, btnCta, inputCls, lbl, lineBtn, quiet, rowLine, solidBtn, useNames } from "./bits";
import { ListCard } from "./Home";
import { AdminNav, ChkPage, ErrorBox, useChk } from "./shell";

const loadDone = () => rpc<(Card & { next_note: string | null; finished_by: string | null })[] | null>("chk_finished");
export function Finished() {
  const { uid, version } = useChk();
  const { data, error } = useData(uid, "finished", loadDone, version);
  const names = useNames();
  return (
    <ChkPage title="Finished" sub="The last 100 lists that were closed.">
      {error && <ErrorBox>{error}</ErrorBox>}
      {!data ? !error && <Loading /> : !data.length ? <Empty>No finished lists yet.</Empty> : <ul className="!m-0 grid max-w-3xl list-none gap-3 !p-0">{data.map((l) => <ListCard key={l.id} l={l}><p className={`!mb-0 !mt-1 break-words text-[13px] ${quiet}`}>Finished {dayOf(l.finished_at!)}{l.finished_by ? ` by ${names([l.finished_by])}` : ""}{l.next_note ? `. For next time: ${l.next_note}` : ""}</p></ListCard>)}</ul>}
    </ChkPage>
  );
}

const loadScreens = () => rpc<{ screens: Screen[]; lists: { id: string; title: string }[] } | null>("chk_screen_list");
export function Screens() {
  const { uid, version, can, run } = useChk();
  const { data, error } = useData(uid, "screens", loadScreens, version);
  const [edit, setEdit] = useState<Screen | "new" | null>(null);
  const [code, setCode] = useState<{ name: string; code: string } | null>(null);
  const [gone, setGone] = useState<Screen | null>(null);
  if (!can("screens")) return <ChkPage title="Buildspace screen"><ErrorBox>You can&apos;t set up screens. Ask a Lead.</ErrorBox></ChkPage>;
  const pair = async (s: { id: string; name: string }) => { const c = await run<string>("chk_screen_code", { p_id: s.id }); if (c) setCode({ name: s.name, code: c }); };
  return (
    <ChkPage title="Buildspace screen" sub="Show the lists on the projector. Ticks show up as they're made. It needs no sign-in and can't change anything." actions={<AdminNav />}>
      {error && <ErrorBox>{error}</ErrorBox>}
      <button type="button" onClick={() => setEdit("new")} className={`${solidBtn} mb-3 min-h-11 w-full sm:w-auto`}>+ Add a screen</button>
      {!data ? !error && <Loading /> : (
        <ul className={`${box} !m-0 max-w-3xl list-none !p-0`}>{data.screens.map((s) => (
          <li key={s.id} className={`flex flex-wrap items-center gap-2 px-3.5 py-3 text-sm ${rowLine}`}>
            <span className="min-w-0 flex-1 basis-48"><b className="break-words">{s.name}</b><span className={`block text-xs ${quiet}`}>{s.lists.length ? s.lists.map((id) => data.lists.find((l) => l.id === id)?.title).filter(Boolean).join(", ") || "Its lists are finished" : "Every list that's going"}</span><span className={`block text-xs ${quiet}`}>{s.paired ? `Paired${s.seen ? `, last seen ${stamp(s.seen)}` : ""}` : "Not paired yet"}</span></span>
            <button type="button" onClick={() => pair(s)} aria-label={`Pair ${s.name}`} className={lineBtn}>{s.paired ? "Pair another screen" : "Get a code"}</button><button type="button" onClick={() => setEdit(s)} aria-label={`Edit ${s.name}`} className={lineBtn}>Edit</button><button type="button" onClick={() => setGone(s)} aria-label={`Remove ${s.name}`} className={lineBtn}>×</button>
          </li>))}{!data.screens.length && <li className={`p-4 text-sm ${quiet}`}>No screens yet.</li>}</ul>
      )}
      <p className={`mt-3 max-w-3xl text-sm ${quiet}`}>Just want one list up for a while on a laptop you&apos;re signed in on? Open the list, then ⋯ and “Show on the projector”.</p>
      {edit && data && <ScreenSheet s={edit === "new" ? undefined : edit} lists={data.lists} onClose={() => setEdit(null)} onMade={(s) => { setEdit(null); pair(s); }} />}
      {code && (
        <Sheet title={`Pair ${code.name}`} onClose={() => setCode(null)}>
          <ol className="list-decimal pl-5 text-sm"><li>On the projector&apos;s browser, open <b className="break-all">{window.location.host}/checklist-tv</b>.</li><li>Type this code. It works for 15 minutes.</li></ol>
          <p className="my-4 text-center font-mono text-5xl font-extrabold tracking-[0.2em] text-[color:var(--p-accent)]">{code.code}</p>
          <p className={`text-xs ${quiet}`}>Any screen that was paired as {code.name} before stops showing it.</p>
        </Sheet>
      )}
      {gone && <Confirm title={`Remove ${gone.name}?`} confirmLabel="Remove" onConfirm={async () => { setGone(null); await run("chk_delete_screen", { p_id: gone.id }, "Screen removed."); }} onCancel={() => setGone(null)}>It goes back to asking for a code.</Confirm>}
    </ChkPage>
  );
}

function ScreenSheet({ s, lists, onClose, onMade }: { s?: Screen; lists: { id: string; title: string }[]; onClose: () => void; onMade: (s: { id: string; name: string }) => void }) {
  const { run } = useChk();
  const [name, setName] = useState(s?.name ?? "Buildspace projector");
  const [every, setEvery] = useState(!s?.lists.length);
  const [on, setOn] = useState<string[]>(s?.lists ?? []);
  const [sec, setSec] = useState(s?.seconds ?? 30);
  return (
    <Sheet title={s ? "Edit screen" : "Add a screen"} onClose={onClose}>
      <form onSubmit={async (e) => { e.preventDefault(); const id = await run<string>("chk_save_screen", { p: { id: s?.id ?? "", name, lists: every ? [] : on, seconds: sec || 30 } }, s ? "Saved." : undefined); if (!id) return; if (s) onClose(); else onMade({ id, name }); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} className={inputCls} /></label>
        <fieldset className="grid gap-1"><legend className={lbl}>What it shows</legend>
          <label className="flex min-h-10 items-center gap-2.5"><input type="radio" name="what" checked={every} onChange={() => setEvery(true)} className="size-5 accent-[#15803d]" />Every list that&apos;s going</label><label className="flex min-h-10 items-center gap-2.5"><input type="radio" name="what" checked={!every} onChange={() => setEvery(false)} className="size-5 accent-[#15803d]" />Only these</label>
          {!every && <div className="pl-6">{lists.map((l) => <label key={l.id} className="flex min-h-10 items-center gap-2.5"><input type="checkbox" checked={on.includes(l.id)} onChange={() => setOn((x) => (x.includes(l.id) ? x.filter((y) => y !== l.id) : [...x, l.id]))} className="size-5 accent-[#15803d]" />{l.title}</label>)}{!lists.length && <p className={quiet}>No lists going right now.</p>}</div>}</fieldset>
        <label className="flex flex-wrap items-center gap-2">With more than one, next list every <input type="number" min={10} max={600} required value={sec || ""} onChange={(e) => setSec(Number(e.target.value))} className={`${inputCls} !w-24`} /> seconds</label>
        <p className={`!m-0 ${quiet}`}>People show as a first name and last initial. Lists for mentors and Leads only, or only for the people on them, can&apos;t go on a screen.</p>
        <button disabled={!every && !on.length} className={`${btnCta} ${bigBtn}`}>{s ? "Save" : "Add and get a code"}</button>
      </form>
    </Sheet>
  );
}

export default function Settings() {
  return <ChkPage title="Settings" actions={<div className="flex flex-wrap items-center gap-2"><AdminNav /><AllSettingsLink app="checklists" /></div>}><SettingsForm /></ChkPage>;
}
/** The form alone, also shown in the Settings app. */
export function SettingsForm() {
  const { boot, can, run } = useChk();
  const [s, setS] = useState<S>(boot.settings);
  const [state, setState] = useState<"" | "busy" | "saved">("");
  if (!can("settings")) return <ErrorBox>You can&apos;t change the settings. Ask a Lead.</ErrorBox>;
  const put = (p: Partial<S>) => { setS((x) => ({ ...x, ...p })); setState(""); };
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setState("busy"); setState((await run("chk_save_settings", { p: s })) === undefined ? "" : "saved"); }} className={`${box} grid max-w-2xl gap-5 p-5 text-sm`}>
      <Check on={s.assigned_only} onChange={(assigned_only) => put({ assigned_only })} title={`New lists: ${RULE_TITLE.toLowerCase()}`}>{RULE_TEXT} This is only what new lists and templates start with; each list, and each item, can be set on its own.</Check>
      <Check on={s.remind_day} onChange={(remind_day) => put({ remind_day })} title="Remind people the day before a round is due">Only people with items still open, and only about those.</Check>
      <label className="grid gap-1.5"><b>And again this many hours before</b><select value={s.remind_hours} onChange={(e) => put({ remind_hours: Number(e.target.value) })} className={`${inputCls} !w-44`}><option value={0}>Don&apos;t</option>{[1, 2, 3, 4, 6, 8, 12].map((h) => <option key={h} value={h}>{h} hour{h === 1 ? "" : "s"}</option>)}</select></label>
      <div className="flex items-center gap-3"><button disabled={state === "busy"} className={`${solidBtn} min-h-11`}>{state === "busy" ? "Saving…" : "Save"}</button>{state === "saved" && <span role="status" className="font-semibold">✓ Saved</span>}</div>
    </form>
  );
}
