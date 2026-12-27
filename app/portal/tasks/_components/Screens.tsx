"use client";
// Shop TVs: which boards each one shows, and the code that pairs it.
import { useState } from "react";
import type { Screen } from "@/lib/tasks";
import { rpc, useList } from "@/lib/tasks-client";
import { bigBtn, box, btnCta, btnGhost, btnSmall, inputCls, lbl, Loading, Sheet, solidBtn } from "./bits";
import { HoldConfirm } from "./hold";
import { AdminNav, ErrorBox, TaskPage, useTasks } from "./shell";

const loadScreens = () => rpc<Screen[] | null>("tsk_screen_list");
const quiet = "text-[color:var(--t-muted)]";

export default function Screens() {
  const { uid, version, board, can, run } = useTasks();
  const { data, error } = useList<Screen[] | null>(uid, "screens", loadScreens, version);
  const [edit, setEdit] = useState<Screen | "new" | null>(null);
  const [code, setCode] = useState<{ name: string; code: string } | null>(null);
  const [gone, setGone] = useState<Screen | null>(null);
  if (!can("boards")) return <TaskPage title="Shop TV"><ErrorBox>You can&apos;t set up screens. Ask a Lead.</ErrorBox></TaskPage>;
  const pair = async (s: { id: string; name: string }) => { const c = await run<string>("tsk_screen_code", { p_id: s.id }); if (c) setCode({ name: s.name, code: c }); };
  return (
    <TaskPage title="Shop TV" sub="Show boards on a screen in the shop. It needs no sign-in and can't change anything." actions={<AdminNav />}>
      {error && <ErrorBox>{error}</ErrorBox>}
      <button type="button" onClick={() => setEdit("new")} className={`${solidBtn} mb-3`}>+ Add a screen</button>
      {!data ? !error && <Loading /> : (
        <ul className={`${box} max-w-3xl`}>
          {data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 border-b border-[color:var(--t-row-line)] px-3.5 py-3 text-sm last:border-b-0">
              <span className="min-w-0 flex-1 basis-48"><b className="break-words">{s.name}</b><span className={`block text-xs ${quiet}`}>{s.boards.map((id) => board(id)?.name).filter(Boolean).join(", ") || "No boards picked"}</span>
                <span className={`block text-xs ${quiet}`}>{s.paired ? `Paired${s.seen ? `, last seen ${new Date(s.seen).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" })}` : ""}` : "Not paired yet"}</span></span>
              <button type="button" onClick={() => pair(s)} aria-label={`Pair ${s.name}`} className={btnGhost}>{s.paired ? "Pair another screen" : "Get a code"}</button>
              <button type="button" onClick={() => setEdit(s)} aria-label={`Edit ${s.name}`} className={btnSmall}>Edit</button>
              <button type="button" onClick={() => setGone(s)} aria-label={`Remove ${s.name}`} className={btnSmall}>×</button>
            </li>
          ))}
          {!data.length && <li className={`p-4 text-sm ${quiet}`}>No screens yet.</li>}
        </ul>
      )}
      {edit && <ScreenSheet s={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onMade={(s) => { setEdit(null); pair(s); }} />}
      {code && (
        <Sheet title={`Pair ${code.name}`} onClose={() => setCode(null)}>
          <ol className="list-decimal pl-5 text-sm"><li>On the TV&apos;s browser, open <b>{window.location.host}/tv</b>.</li><li>Optional: add that page to the Home Screen and open the new icon, so it starts like an app.</li><li>Type this code. It works for 15 minutes.</li></ol>
          <p className="my-4 text-center font-mono text-5xl font-extrabold tracking-[0.2em] text-[color:var(--p-accent)]">{code.code}</p>
          <p className={`text-xs ${quiet}`}>Any screen that was paired as {code.name} before stops showing it.</p>
        </Sheet>
      )}
      {gone && <HoldConfirm title={`Remove ${gone.name}?`} label="Hold to remove" onConfirm={async () => { setGone(null); await run("tsk_delete_screen", { p_id: gone.id }, "Screen removed."); }} onCancel={() => setGone(null)}>The TV goes back to asking for a code.</HoldConfirm>}
    </TaskPage>
  );
}

function ScreenSheet({ s, onClose, onMade }: { s?: Screen; onClose: () => void; onMade: (s: { id: string; name: string }) => void }) {
  const { boot, run } = useTasks();
  const all = boot.boards.filter((b) => !b.archived && !b.staff_only);
  const [name, setName] = useState(s?.name ?? "Shop TV");
  const [on, setOn] = useState<string[]>(s?.boards ?? all.filter((b) => b.kind === "subteam").map((b) => b.id));
  const [sec, setSec] = useState(s?.seconds ?? 30);
  const save = async () => { const id = await run<string>("tsk_save_screen", { p: { id: s?.id ?? "", name, boards: on, seconds: sec } }, s ? "Saved." : undefined); if (!id) return; if (s) onClose(); else onMade({ id, name }); };
  return (
    <Sheet title={s ? "Edit screen" : "Add a screen"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-4 text-sm">
        <label className="grid gap-1.5"><span className={lbl}>Name</span><input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} className={inputCls} /></label>
        <fieldset><legend className={lbl}>Boards it shows</legend>{all.map((b) => <label key={b.id} className="flex min-h-10 items-center gap-2.5"><input type="checkbox" checked={on.includes(b.id)} onChange={() => setOn((l) => (l.includes(b.id) ? l.filter((x) => x !== b.id) : [...l, b.id]))} className="size-5 accent-[#15803d]" />{b.name}</label>)}</fieldset>
        {on.length > 1 && <label className="flex items-center gap-2">Next board every <input type="number" min={10} max={600} required value={sec || ""} onChange={(e) => setSec(Number(e.target.value))} className={`${inputCls} !w-24`} /> seconds</label>}
        <p className={quiet}>People show as a first name and last initial. Boards for mentors and Leads only can&apos;t go on a TV.</p>
        <button disabled={!on.length} className={`${btnCta} ${bigBtn}`}>{s ? "Save" : "Add and get a code"}</button>
      </form>
    </Sheet>
  );
}
