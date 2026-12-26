"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Seg } from "@/components/portal/look";
import { TYPES, docHref, type DocRow, type Wanted } from "@/lib/docs";
import { taskHref } from "@/lib/tasks";
import { rpc } from "@/lib/inventory-client";
import { Badge, DocFind, Empty, TopicPick, dot } from "./bits";
import { Page, useDocs, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, card, errorBox, inputCls, lbl, linkBtn, muted } from "./ui";

type NewFile = DocRow & { folder: string | null };
interface Box { topic: NewFile[]; topic_n: number; check: DocRow[]; check_n: number; gone: { id: string; title: string; mime: string | null; kind: string; name: string | null; folder: string | null; at: string }[] }

export function Inbox() {
  const { can, reload: reboot } = useDocs();
  const [show, setShow] = useState("all"), [done, setDone] = useState<Record<string, string>>({});
  const { data, err } = useLoad("inbox", () => rpc<Box>("doc_inbox"));
  const finish = (id: string, what: string) => { setDone((o) => ({ ...o, [id]: what })); reboot(); };
  const { data: wanted } = useLoad("wanted", () => rpc<Wanted[]>("doc_wanted"));
  const asks = (wanted ?? []).filter((w) => !done[w.id]).length;
  const n = (k: "topic" | "check") => (data ? Math.max(0, data[`${k}_n`] - data[k].filter((d) => done[d.id]).length) : 0);
  const h2 = "!mb-2.5 !mt-6 font-display !text-xl font-bold text-[color:var(--t-title)]";
  return (
    <Page title="Inbox" sub="New files to label, old docs to check, and docs people asked for."
      actions={data && <Seg label="Show" active={show} onPick={setShow} items={[{ key: "all", label: `All (${n("topic") + n("check") + asks})` }, { key: "topic", label: `Needs a topic (${n("topic")})` }, { key: "check", label: `Needs a check (${n("check")})` }, { key: "want", label: `Wanted (${asks})` }]} />}>
      {err && <p role="alert" className={errorBox}>{err}</p>}
      {!data && !err && <p className={muted}>Loading…</p>}
      {data && (show === "all" || show === "topic") && (
        <div className={`${card} overflow-hidden`}>
          <div className={`${lbl} hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.3fr)_150px_170px] gap-4 border-b border-[color:var(--t-line)] px-4 py-3 lg:grid`}><span>New in Drive</span><span>Folder</span><span>Topic</span><span>Type</span><span /></div>
          {data.topic.map((d) => <FileRow key={d.id} d={d} done={done[d.id]} onDone={(w) => finish(d.id, w)} />)}
          {!data.topic.length && <Empty>Every file from Drive has a topic.</Empty>}
          {data.topic_n > data.topic.length && <Empty>And {data.topic_n - data.topic.length} more. Setting a topic on their folder files them all at once{can("folders") ? <> (<Link href="/portal/documentation/folders">Folders</Link>)</> : ""}.</Empty>}
        </div>
      )}
      <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-2">
        {data && (show === "all" || show === "check") && (
          <section className="min-w-0"><h2 className={h2}>Needs a check</h2><div className={card}>
            {data.check.map((d) => <CheckRow key={d.id} d={d} done={done[d.id]} onDone={(w) => finish(d.id, w)} />)}
            {!data.check.length && <Empty>Nothing to check right now.</Empty>}</div></section>
        )}
        {wanted && (show === "want" || (show === "all" && wanted.length > 0)) && (
          <section className="min-w-0"><h2 className={h2}>Wanted</h2><div className={card}>
            {wanted.map((w) => <WantRow key={w.id} w={w} done={done[w.id]} onDone={(x) => finish(w.id, x)} />)}
            {!wanted.length && <Empty>Nobody is waiting for a doc. When a search finds nothing, people can ask for it, and it shows up here.</Empty>}</div></section>
        )}
        {data && show === "all" && data.gone.length > 0 && (
          <section className="min-w-0"><h2 className={h2}>Left Drive this month</h2><ul className={`${card} !m-0 !list-none !p-0`}>
            {data.gone.map((g) => <li key={g.id} className="flex items-center gap-3 border-b border-[color:var(--t-row-line)] px-4 py-2.5 last:border-b-0"><Badge d={g} /><span className="min-w-0 flex-1"><b className="block break-words text-sm font-semibold">{g.title}</b><span className={`text-[12.5px] ${muted}`}>{dot(g.folder, `gone ${new Date(g.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`)}</span></span></li>)}</ul>
            <p className={`mt-2 text-[13px] ${muted}`}>These were deleted or moved out of the folders shown here. Putting one back in Drive brings it back with its labels.</p></section>
        )}
      </div>
    </Page>
  );
}

const Done = ({ children }: { children: ReactNode }) => <span role="status" className="text-sm font-semibold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]">✓ {children}</span>;

function FileRow({ d, done, onDone }: { d: NewFile; done?: string; onDone: (what: string) => void }) {
  const { can } = useDocs();
  const [topics, setTopics] = useState<string[]>([]), [type, setType] = useState(d.type ?? "");
  const { save, busy, mark } = useSave();
  return (
    <div className="grid grid-cols-1 items-center gap-x-4 gap-y-2 border-b border-[color:var(--t-row-line)] px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.3fr)_150px_170px]">
      <span className="flex min-w-0 items-center gap-3"><Badge d={d} /><Link href={docHref(d.code)} className="min-w-0 break-words text-[14.5px] font-semibold text-[color:var(--p-text)]! no-underline hover:underline">{d.title}</Link></span>
      <span className={`min-w-0 break-words text-[13.5px] ${muted}`}>{d.folder}</span>
      {done ? <Done>{done}</Done> : <>
        <TopicPick value={topics} onChange={setTopics} />
        <select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)} className={`${inputCls} !py-1.5 text-sm`}><option value="">Pick a type</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="flex flex-wrap items-center gap-2 lg:justify-end">{can("organize") && <button type="button" disabled={busy} className={btnGhost} onClick={() => save(async () => { await rpc("doc_hide", { p_ids: [d.id], p_on: true }); onDone("Hidden"); })}>Hide</button>}
          <button type="button" disabled={busy || !topics.length} className={btnCta} onClick={() => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { topics, ...(type ? { type } : {}) } }); onDone("Filed"); })}>File it</button>{mark}</span></>}
    </div>
  );
}

function CheckRow({ d, done, onDone }: { d: DocRow; done?: string; onDone: (what: string) => void }) {
  const [finding, setFinding] = useState(false);
  const { save, busy, mark } = useSave();
  const old = !!d.checked;
  return (
    <div className="border-b border-[color:var(--t-row-line)] px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge d={d} /><span className="min-w-0 flex-[1_1_12rem]"><Link href={docHref(d.code)} className="block break-words text-[14.5px] font-semibold text-[color:var(--p-text)]! no-underline hover:underline">{d.title}</Link>
          <span className={`text-[12.5px] ${muted}`}>{dot(d.owner ?? d.by, d.checked ? `last checked ${new Date(d.checked).toLocaleDateString("en-US", { month: "short", year: "numeric" })}` : d.check_by ? "past its check-by date" : "never checked")}</span></span>
        {done ? <Done>{done}</Done> : old ? <span className="flex flex-wrap gap-2"><button type="button" className={btnGhost} onClick={() => setFinding(!finding)}>Replaced by…</button><button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => { await rpc("doc_check", { p_id: d.id }); onDone("Checked"); })}>Still right</button></span>
          : <Link href={docHref(d.code)} className={btnCta}>Read and check</Link>}
      </div>
      {mark}{finding && !done && <div className="mt-2"><DocFind not={d.id} onCancel={() => setFinding(false)} onPick={(x) => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { replaced_by: x.id } }); onDone("Replaced"); })} /></div>}
    </div>
  );
}

interface TaskBoards { boards: { id: string; name: string; manages: boolean; archived?: unknown }[] }

/** Something people looked for and didn't find. */
function WantRow({ w, done, onDone }: { w: Wanted; done?: string; onDone: (what: string) => void }) {
  const { can } = useDocs();
  const [open, setOpen] = useState<"find" | "task" | null>(null), [boards, setBoards] = useState<TaskBoards["boards"] | null>(null), [task, setTask] = useState(w.task);
  const { save, busy, mark } = useSave();
  const plan = () => save(async () => {
    const b = ((await rpc<TaskBoards | null>("tsk_boot"))?.boards ?? []).filter((x) => x.manages && !x.archived);
    if (!b.length) throw new Error("You need a board you manage in Tasks for this.");
    setBoards(b); setOpen("task");
  }, "");
  const make = (board: string) => save(async () => {
    const r = await rpc<{ n: number }>("tsk_create", { p: { board, title: `Write a doc: ${w.q}`, body: `${w.n} ${w.n === 1 ? "person" : "people"} asked for this in Documentation.` } });
    await rpc("doc_want_done", { p_id: w.id, p_task: r.n });
    setTask(r.n); setOpen(null);
  }, "✓ Task made");
  return (
    <div className="border-b border-[color:var(--t-row-line)] px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-[1_1_12rem]"><b className="block break-words text-[14.5px] font-semibold">{w.q}</b>
          <span className={`text-[12.5px] ${muted}`} title={w.who.join(", ")}>{dot(`Asked by ${w.n === 1 ? w.who[0] : `${w.n} people`}`, w.searched > 0 && `searched ${w.searched} ${w.searched === 1 ? "time" : "times"}`)}{task && <> · <Link href={taskHref(task)}>TSK-{task}</Link></>}</span></span>
        {done ? <Done>{done}</Done> : <span className="flex flex-wrap gap-2">
          {!task && <button type="button" disabled={busy} className={btnGhost} onClick={plan}>Make a task</button>}
          {can("write") && <Link href={`/portal/documentation/new?want=${w.id}&title=${encodeURIComponent(w.q)}`} className={btnCta}>Write it</Link>}</span>}
      </div>
      {!done && <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]"><button type="button" className={linkBtn} onClick={() => setOpen(open === "find" ? null : "find")}>We have this already</button><button type="button" disabled={busy} className={linkBtn} onClick={() => save(async () => { await rpc("doc_want_done", { p_id: w.id }); onDone("Set aside"); })}>Set aside</button>{mark}</div>}
      {open === "task" && !done && <div className="mt-2 flex flex-wrap items-center gap-2"><label htmlFor={`b-${w.id}`} className="text-[13px]">Which board?</label>
        <select id={`b-${w.id}`} value="" disabled={busy} onChange={(e) => e.target.value && make(e.target.value)} className={`${inputCls} !w-auto min-w-0 max-w-full !py-1.5 text-sm`}><option value="">Pick a board</option>{boards?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select><button type="button" className={btnGhost} onClick={() => setOpen(null)}>Cancel</button></div>}
      {open === "find" && !done && <div className="mt-2"><DocFind find="Find the doc that answers it" onCancel={() => setOpen(null)} onPick={(x) => save(async () => { await rpc("doc_want_done", { p_id: w.id, p_item: x.id }); onDone("They'll get a link"); })} /></div>}
    </div>
  );
}
