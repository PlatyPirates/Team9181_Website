"use client";
// Everything about one item: what's wrong, who's on it, where it lives, photos, and what happened.
import Link from "next/link";
import { useCallback, useState, type ReactNode } from "react";
import { GONE, STUCK, binOf, isOpen, mayTick, short, stamp, stateOf, type Item, type List, type LogRow } from "@/lib/checklists";
import { change, errMsg, rpc, useData } from "@/lib/checklists-client";
import { partHref } from "@/lib/inventory";
import { removePhoto } from "../actions";
import { Face, PeoplePick, Sheet, bigBtn, btnCta, inputCls, lbl, lineBtn, quiet, solidBtn, stuckText, toast, useNames } from "./bits";
import { ItemSheet } from "./ItemForm";
import { useChk } from "./shell";
import { PhotoGrid, PhotoInput, type Ticker } from "./ticks";

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="mt-4"><h3 className="!mb-1 !mt-0 font-body text-[13px] font-bold text-[color:var(--t-title)]">{title}</h3><div className="text-sm">{children}</div></section>;

export function ItemPanel({ i, l, t, onClose, sheet }: { i: Item; l: List; t: Ticker; onClose: () => void; sheet?: boolean }) {
  const { uid, boot, run, refresh, version, ops, person, online } = useChk();
  const names = useNames();
  const { round, rounds } = t.rules;
  const load = useCallback(() => rpc<LogRow[] | null>("chk_history", { p_list: l.id, p_item: i.id }), [l.id, i.id]);
  const log = useData<LogRow[] | null>(uid, `log:${i.id}`, load, version).data;
  const [edit, setEdit] = useState(false);
  const [task, setTask] = useState(false);
  const s = stateOf(i, round, rounds), m = i.marks[round], sec = l.sections.find((x) => x.id === i.section), bin = binOf(i);
  const may = l.ticks && mayTick(i, l), live = !l.finished_at;
  const only = i.assigned_only ?? l.assigned_only;
  // Names come from the item, then from its section.
  const who = i.who.length || i.subteam ? i.who : sec?.who ?? [], team = i.who.length || i.subteam ? i.subteam : sec?.subteam ?? null;
  return (
    <div>
      {!sheet && <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className={`!m-0 text-[13px] ${quiet}`}>{sec?.name}</p><h2 className="!m-0 break-words font-display text-xl font-bold leading-tight text-[color:var(--t-title)]">{i.title}</h2></div><button type="button" onClick={onClose} aria-label="Close" className={`grid size-10 shrink-0 place-items-center text-xl ${quiet}`}>×</button></div>}
      {s === "stuck" && m?.stuck && (
        <div className="mt-3 rounded-xl bg-[#d97706]/15 p-3 text-sm"><b className={stuckText}>Stuck: {STUCK[m.stuck].is.toLowerCase().replace("can't", "can’t")}</b>{m.note && <p className="!my-1 break-words">“{m.note}”</p>}<p className={`!m-0 text-[12.5px] ${quiet}`}>{names(m.sby ? [m.sby] : [])}{m.sat ? `, ${stamp(m.sat)}` : ""}</p></div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {live && may && s === "stuck" && m?.stuck && <button type="button" onClick={() => t.fixed(i)} className={`${solidBtn} min-h-11`}>{STUCK[m.stuck].fixed}</button>}
        {live && s === "stuck" && (m?.task ? <Link href={`/portal/tasks/t/${m.task}`} className={`${lineBtn} min-h-11`}>Open the task</Link> : l.runs && boot.tasks && <button type="button" onClick={() => setTask(true)} className={`${lineBtn} min-h-11`}>Make it a task</button>)}
        {live && may && s === "open" && <button type="button" onClick={() => t.toggle(i)} className={`${solidBtn} min-h-11`}>{i.count > 1 ? "Count it" : "Check it off"}</button>}
        {live && may && (s === "done" || s === "gone" || s === "skip") && <button type="button" onClick={() => t.toggle(i)} className={`${lineBtn} min-h-11`}>{s === "done" ? "Uncheck it" : "Put it back"}</button>}
        {live && l.ticks && s !== "stuck" && isOpen(s) && <button type="button" onClick={() => t.stuck(i)} className={`${lineBtn} min-h-11`}>Something&apos;s wrong</button>}
        {live && l.ticks && !who.includes(uid) && may && isOpen(s) && !i.who.length && <button type="button" onClick={() => ops.add(i, { k: "take" })} className={`${lineBtn} min-h-11`}>I&apos;ll do it</button>}
        {live && l.ticks && i.who.includes(uid) && isOpen(s) && <button type="button" onClick={() => ops.add(i, { k: "drop" })} className={`${lineBtn} min-h-11`}>Take me off it</button>}
        {live && may && isOpen(s) && <button type="button" onClick={() => t.gone(i, "skip")} className={`${lineBtn} min-h-11`}>Not needed</button>}
      </div>
      {m?.by && (m.done || m.gone) && <p className={`!mb-0 !mt-2 text-[12.5px] ${quiet}`}>{m.done ? "Checked off" : GONE[m.gone!]} by {names([m.by])}{m.at ? `, ${stamp(m.at)}` : ""}</p>}
      <Part title="Who's on it">
        {l.runs && live ? <PeoplePick label={`Put someone on ${i.title}`} value={i.who} onChange={(v) => run("chk_save_item", { p: { id: i.id, who: v } })} />
          : who.map((id) => <span key={id} className="mr-3 inline-flex items-center gap-1.5"><Face id={id} size={24} />{short(person(id)?.name ?? "Former member")}</span>)}
        {(!who.length || (l.runs && !i.who.length)) && <p className={`!m-0 ${quiet}`}>{team ? `The ${team} sub-team` : who.length && l.runs ? `${names(who)}, from the section` : !who.length ? "Anyone" : ""}</p>}
        {only && <p className={`!mb-0 !mt-1 text-[12.5px] ${quiet}`}>{who.length || team ? "Only they, and whoever runs the list, can check it off." : "Anyone can check it off, because nobody's on it."}</p>}
      </Part>
      {(bin || i.part) && <Part title="Where it lives">{bin ? `Bin ${bin}` : "No bin set"}{i.part && <span className={quiet}> {i.bin ? "" : "from Inventory"} · {boot.inventory ? <Link href={partHref(i.part.code)} className="text-[color:var(--p-accent)]!">{i.part.name}</Link> : i.part.name}</span>}</Part>}
      <Part title="How many">{i.count}{i.optional ? ", optional" : ", must-have"}{m?.qty && !m.done ? `. ${m.qty} so far` : ""}</Part>
      {i.note && <Part title="Note"><span className="whitespace-pre-wrap break-words">{i.note}</span></Part>}
      <Part title="Photos">
        <PhotoGrid list={t.photos(i)} title={i.title} onRemove={live ? async (p) => { const r = await removePhoto(p.id).catch(() => ({ error: "No connection. The photo is still there." })); if (r.error) toast({ text: r.error, bad: true }); refresh(); } : undefined} />
        {live && l.ticks ? <PhotoInput label={i.photo ? "Add a photo (needed before it's checked off)" : "Add a photo"} onPick={(f) => t.photo(i, f)} /> : !i.photos.length && <span className={quiet}>None</span>}
      </Part>
      <Part title="What happened">
        {log ? log.length ? <ul className={`!m-0 list-none !p-0 text-[12.5px] ${quiet}`}>{log.map((x) => <li key={x.id} className="break-words py-0.5">{stamp(x.at)} · {names(x.by ? [x.by] : [], true)}{x.by ? ": " : ""}{x.body}</li>)}</ul> : <span className={quiet}>Nothing yet.</span> : <span className={quiet}>{online ? "Loading…" : "Needs a signal."}</span>}
      </Part>
      {l.runs && live && <button type="button" onClick={() => setEdit(true)} className={`${lineBtn} mt-4 w-full`}>Edit this item</button>}
      {edit && <ItemSheet list={l} item={i} onClose={() => setEdit(false)} onRemoved={onClose} />}
      {task && <TaskSheet i={i} round={round} onClose={() => setTask(false)} />}
    </div>
  );
}

const loadBoards = () => rpc<{ id: string; name: string; subteam: string | null }[]>("chk_task_boards");
function TaskSheet({ i, round, onClose }: { i: Item; round: string; onClose: () => void }) {
  const { uid, version, refresh } = useChk();
  const { data } = useData(uid, "task-boards", loadBoards, version);
  const [board, setBoard] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const on = board ?? data?.find((b) => b.subteam && b.subteam === i.subteam)?.id ?? data?.[0]?.id ?? "";
  return (
    <Sheet title="Make it a task" onClose={onClose}>
      <form className="grid gap-4 text-sm" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        try {
          const r = await change<{ n: number; task_alerts: number }>("chk_make_task", { p_item: i.id, p_round: round, p_board: on });
          if (r.task_alerts) fetch("/api/tasks/notify", { method: "POST", keepalive: true }).catch(() => {});
          toast({ text: `Task ${r.n} made.` }); refresh(); onClose();
        } catch (x) { toast({ text: errMsg(x), bad: true }); setBusy(false); }
      }}>
        <p className="!m-0">For something somebody has to fix, buy or build. The item stays stuck here until it&apos;s sorted.</p>
        <label className="grid gap-1"><span className={lbl}>Board</span><select value={on} onChange={(e) => setBoard(e.target.value)} className={inputCls}>{data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <button disabled={busy || !on} className={`${btnCta} ${bigBtn}`}>{busy ? "Making it…" : "Make the task"}</button>
      </form>
    </Sheet>
  );
}
