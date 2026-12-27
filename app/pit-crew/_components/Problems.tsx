"use client";
// The list of robot problems, worst first, and everything the crew does with one.
import { useEffect, useState } from "react";
import { box, Btn, field, head, lbl, muted, Note } from "@/app/scout/_components/ui";
import { viewUrls } from "@/lib/files-client";
import { errMsg, rpc } from "@/lib/inventory-client";
import { matchName } from "@/lib/scouting";
import { SEVERITIES, SEVERITY, byWorst, pitTime, type Problem } from "@/lib/pit-crew";
import { taskHref, tsk } from "@/lib/tasks";
import { PhotoButton, ProblemForm } from "./ProblemForm";
import { useCrew } from "./state";

const small = "!min-h-[44px] !px-3 !py-1.5 text-sm";
export const ago = (at: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
export const Sev = ({ s }: { s: Problem["severity"] }) => <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-bold text-white" style={{ background: SEVERITY[s].color }}>{SEVERITY[s].label}</span>;

export function ProblemsTab({ start }: { start: boolean }) {
  const { crew, now, next, last, rows } = useCrew();
  const [adding, setAdding] = useState(start);
  const [dismissed, setDismissed] = useState<string | null>(() => { try { return localStorage.getItem("crew-fine"); } catch { return null; } });
  const all = crew.problems ?? [], open = all.filter((p) => p.status === "open").sort(byWorst), waiting = all.filter((p) => p.status === "waiting");
  const time = pitTime(next, now), stop = open.filter((p) => p.severity === "stop").length;
  const add = () => { setAdding(true); window.scrollTo(0, 0); };
  if (adding) return <section className={box}><h2 className={`${head} mb-4`}>{crew.can.edit ? "New problem" : "Report a robot problem"}</h2><ProblemForm onDone={() => { setAdding(false); window.scrollTo(0, 0); }} onCancel={() => setAdding(false)} /></section>;
  // After each match someone says if anything broke, so nothing is forgotten on the way back from the field.
  const key = last?.key && crew.event ? `${crew.event.id}:${last.key}` : null;
  const ask = crew.can.edit && key && dismissed !== key && !all.some((p) => p.match === last!.key && p.event === crew.event!.id) ? last! : null;
  const loose = open.filter((p) => !p.task), over = rows.length > 0 && !next;
  return (
    <>
      {crew.can.approve && waiting.length > 0 && (
        <section aria-label="Reports to check" className="grid gap-3 rounded-2xl border-[3px] border-[#c9a24b] p-3">
          <h2 className={head}>{waiting.length === 1 ? "1 report to check" : `${waiting.length} reports to check`}</h2>
          {waiting.map((p) => <Report key={p.id} p={p} open={open} />)}
        </section>
      )}
      {ask && (
        <section className={`${box} flex flex-wrap items-center gap-3`}>
          <b className="min-w-0 flex-1 basis-40 text-lg">Did anything break in {ask.name}?</b>
          <Btn className={small} onClick={() => { try { localStorage.setItem("crew-fine", key!); } catch { /* storage off */ } setDismissed(key); }}>No, all good</Btn><Btn main className={small} onClick={add}>Yes, add it</Btn>
        </section>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className={head}>{open.length ? `${open.length} open ${open.length === 1 ? "problem" : "problems"}` : "No open problems"}</h2>
          {open.length > 0 && next && time && <p className={`mb-0 ${time.tone === "calm" ? muted : "font-bold"}`}>{time.tone === "now" ? `${next.name}: ${time.text.toLowerCase()}.` : `${time.text} until ${next.name} ${next.queue ? "queues" : "starts"}.`}{stop ? ` ${stop === 1 ? "1 keeps" : `${stop} keep`} us from playing.` : ""}</p>}</div>
        {crew.can.edit && <Btn main onClick={add}>+ Add a problem</Btn>}
      </div>
      {over && loose.length > 0 && crew.can.edit && crew.can.tasks && <ToTasks list={loose} title={`Our matches are done, and ${loose.length === 1 ? "1 problem isn't" : `${loose.length} problems aren't`} fixed`} />}
      {!open.length && <p className={`${box} mb-0 ${muted}`}>When something breaks, add it here so everyone in the pit knows what to fix.</p>}
      <ul className="m-0 grid list-none gap-3 p-0">{open.map((p) => <li key={p.id}><Card p={p} /></li>)}</ul>
      {!over && loose.length > 0 && crew.can.edit && crew.can.tasks && <ToTasks list={loose} title="Can't fix it here?" />}
      {!crew.can.edit && <p className={`mb-0 text-sm ${muted}`}>You can look, but not change this list. If you see a new problem, report it and the pit crew checks it. <button type="button" className="font-semibold underline" onClick={add}>Report a problem</button></p>}
      {!crew.can.edit && <MyReports />}
    </>
  );
}

const SAID: Record<Problem["status"], string> = { waiting: "Waiting for the pit crew to check it", open: "The pit crew is on it", fixed: "Fixed", declined: "Not added" };
/** What this person reported, and what the pit crew did with it. */
export function MyReports() {
  const { crew, now } = useCrew();
  if (!crew.mine.length) return null;
  return (
    <section><h2 className={`${head} mb-2`}>Your reports</h2>
      <ul className="m-0 grid list-none gap-2 p-0">{crew.mine.map((p) => <li key={p.id} className={box}><b className="break-words">{p.title}</b><span className={`block text-sm ${muted}`}>{[p.match && matchName(p.match), ago(p.at, now)].filter(Boolean).join(" · ")}</span><span className="block font-semibold">{SAID[p.status]}{p.status === "declined" && p.reason ? `: ${p.reason}` : ""}{p.status === "fixed" && p.fix ? `: ${p.fix}` : ""}</span><Photos p={p} /></li>)}</ul>
    </section>
  );
}

/** A member's report: accept it, or say why not. */
function Report({ p, open }: { p: Problem; open: Problem[] }) {
  const { change, now } = useCrew();
  const [sev, setSev] = useState(p.severity), [no, setNo] = useState(false), [why, setWhy] = useState(""), [same, setSame] = useState("");
  return (
    <article className={box}>
      <b className="text-lg">{p.title}</b>
      <p className={`mb-0 text-sm ${muted}`}>{[p.area, p.match && matchName(p.match), `from ${p.by ?? "someone"}`, ago(p.at, now)].filter(Boolean).join(" · ")}</p>
      {p.detail && <p className="mb-0 mt-1 whitespace-pre-wrap break-words">{p.detail}</p>}
      <Photos p={p} />
      {no ? (
        <div className="mt-3 grid gap-3">
          {open.length > 0 && <label className="grid gap-1"><span className={lbl}>Already on the list?</span><select className={field} value={same} onChange={(e) => setSame(e.target.value)}><option value="">No</option>{open.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>}
          {!same && <label className="grid gap-1"><span className={lbl}>Why not? They&apos;ll see this</span><input className={field} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="It's meant to do that" /></label>}
          <div className="flex flex-wrap gap-2"><Btn main className={small} onClick={() => change({ k: "decline", problem: p.id, reason: same ? "" : why.trim(), ...(same && { same }) })}>{same ? "Add it to that problem" : "Turn it down"}</Btn><Btn className={small} onClick={() => setNo(false)}>Back</Btn></div>
        </div>
      ) : (
        <>
          <div role="group" aria-label="How bad is it?" className="mt-3 flex flex-wrap gap-2">{SEVERITIES.map((s) => <button key={s} type="button" aria-pressed={sev === s} onClick={() => setSev(s)} style={{ borderColor: SEVERITY[s].color, ...(sev === s && { background: SEVERITY[s].color }) }} className={`min-h-[44px] rounded-full border-2 px-3 text-sm font-bold ${sev === s ? "text-white" : ""}`}>{SEVERITY[s].label}</button>)}</div>
          <div className="mt-3 flex flex-wrap gap-2"><Btn main className={small} onClick={() => change({ k: "approve", problem: p.id, severity: sev, area: p.area ?? "" })}>✓ Add to the list</Btn><Btn className={small} onClick={() => setNo(true)}>Not now</Btn></div>
        </>
      )}
    </article>
  );
}

export function Photos({ p }: { p: Problem }) {
  const { photos } = useCrew();
  const paths = p.notes.flatMap((n) => (n.path ? [n.path] : [])), key = paths.join();
  const here = photos.filter((x) => x.problem === p.id);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let on = true;
    if (key) viewUrls("scouting", key.split(",")).then((u) => { if (on) setUrls(u); }).catch(() => { /* no connection: the count still shows */ });
    return () => { on = false; };
  }, [key]);
  if (!paths.length && !here.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private file with a link that expires */}
      {paths.map((x) => (urls[x] ? <a key={x} href={urls[x]} target="_blank" rel="noreferrer"><img src={urls[x]} alt={`Photo of ${p.title}`} loading="lazy" className="size-20 rounded-xl object-cover" /></a> : <span key={x} title="Open Pit Crew on a signed-in phone with a connection to see it" className={`grid size-20 place-items-center rounded-xl border border-dashed border-[color:var(--p-border-strong)] text-2xl ${muted}`}>📷</span>))}
      {here.length > 0 && <span className={`text-sm ${muted}`}>{here.length === 1 ? "1 photo" : `${here.length} photos`} waiting to upload</span>}
    </div>
  );
}

export function Card({ p }: { p: Problem }) {
  const { crew, change, addPhoto, now, token } = useCrew();
  const [on, setOn] = useState(false);
  const [mode, setMode] = useState<"fix" | "note" | "part" | "edit" | "who" | null>(null);
  const [text, setText] = useState("");
  const names = p.who.map((w) => crew.people?.find((x) => x.id === w)?.name ?? "Someone"), mine = !!crew.id && p.who.includes(crew.id);
  const edit = crew.can.edit, fixed = p.status === "fixed";
  const to = (m: typeof mode) => { setText(""); setMode(mode === m ? null : m); };
  const notes = p.notes.filter((n) => n.kind !== "photo"), pics = p.notes.length - notes.length;
  return (
    <article className={`${box} !p-0`} style={{ borderLeft: `8px solid ${fixed ? "#15803d" : SEVERITY[p.severity].color}` }}>
      <button type="button" aria-expanded={on} onClick={() => setOn(!on)} className="block w-full p-4 text-left">
        <span className="flex flex-wrap items-center gap-2"><b className="min-w-0 flex-auto basis-40 break-words text-lg leading-tight">{p.title}</b>{fixed ? <span className="rounded-full bg-[#15803d] px-2.5 py-0.5 text-sm font-bold text-white">✓ Fixed</span> : <Sev s={p.severity} />}</span>
        <span className={`mt-1 block text-sm ${muted}`}>{[p.area, p.match && `${matchName(p.match)}${p.event && p.event !== crew.event?.id ? `, ${p.eventName}` : ""}`, fixed && p.fixedAt ? `fixed ${ago(p.fixedAt, now)}${p.fixedBy ? ` by ${p.fixedBy}` : ""}` : ago(p.at, now), notes.length && `${notes.length} ${notes.length === 1 ? "note" : "notes"}`, pics && `${pics} 📷`].filter(Boolean).join(" · ")}</span>
        {fixed ? p.fix && <span className="mt-1 block">🔧 {p.fix}</span> : <span className="mt-1 block text-sm font-semibold">{names.length ? `🔧 ${names.join(", ")}` : <span className={muted}>Nobody&apos;s on it yet</span>}</span>}
      </button>
      {!on && edit && !fixed && <div className="flex flex-wrap gap-2 px-4 pb-4">{crew.id && <Btn on={mine} className={small} onClick={() => change({ k: "take", problem: p.id, person: crew.id!, on: !mine })}>{mine ? "✓ I'm on it" : "I'm on it"}</Btn>}<Btn className={small} onClick={() => { setOn(true); setMode("fix"); }}>Fixed</Btn></div>}
      {on && (
        <div className="grid gap-3 border-t border-[color:var(--p-border)] p-4">
          {mode === "edit" ? <ProblemForm had={p} onDone={() => setMode(null)} onCancel={() => setMode(null)} /> : <>
            {p.detail && <p className="mb-0 whitespace-pre-wrap break-words">{p.detail}</p>}
            <Photos p={p} />
            {notes.length > 0 && <ul className="m-0 grid list-none gap-2 p-0">{notes.map((n) => <li key={n.id} className="border-l-4 border-[color:var(--p-border-strong)] pl-3"><span className="break-words">{n.kind === "part" ? `🔩 ${n.qty} × ${n.body}${n.stock ? ", taken out of Inventory" : ""}` : n.body}</span><span className={`block text-sm ${muted}`}>{n.by}, {ago(n.at, now)}</span></li>)}</ul>}
            <p className={`mb-0 text-sm ${muted}`}>Added by {p.by ?? "someone who left"}{p.decidedBy ? `, accepted by ${p.decidedBy}` : ""}.{p.task && <> On Tasks as <a href={taskHref(p.task.n)} className="font-semibold underline">{tsk(p.task.n)}</a>{p.task.done && !fixed ? ", which is finished. Mark it fixed here too?" : "."}</>}</p>
            {edit && (
              <div className="flex flex-wrap gap-2">
                {fixed ? <Btn className={small} onClick={() => change({ k: "fix", problem: p.id, on: false })}>It broke again</Btn> : <Btn main={mode !== "fix"} on={mode === "fix"} className={small} onClick={() => to("fix")}>Fixed</Btn>}
                {!fixed && <Btn on={mode === "who"} className={small} onClick={() => to("who")}>Who&apos;s on it</Btn>}
                <Btn on={mode === "note"} className={small} onClick={() => to("note")}>Add a note</Btn><Btn on={mode === "part"} className={small} onClick={() => to("part")}>Part used</Btn>
                {!token && <PhotoButton label="📷 Photo" onPhoto={(b) => addPhoto(p.id, b)} />}
                <Btn className={small} onClick={() => to("edit")}>Edit</Btn>
                {crew.can.approve && !fixed && <Btn alert className={small} onClick={() => { if (window.confirm(`Take “${p.title}” off the list? Use Fixed if someone repaired it.`)) change({ k: "decline", problem: p.id, reason: "Taken off the list" }); }}>Remove</Btn>}
              </div>
            )}
            {mode === "fix" && <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); change({ k: "fix", problem: p.id, on: true, note: text.trim() }); setMode(null); setOn(false); }}><label className="grid gap-1"><span className={lbl}>What fixed it? You can leave this empty</span><input autoFocus className={field} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="New belt, tightened the motor mount" /></label><Btn main type="submit">✓ Mark as fixed</Btn></form>}
            {mode === "note" && <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { change({ k: "note", problem: p.id, text: text.trim() }); setMode(null); } }}><label className="grid gap-1"><span className={lbl}>Note</span><textarea autoFocus rows={2} className={field} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label><Btn main type="submit" disabled={!text.trim()}>Add the note</Btn></form>}
            {mode === "who" && <div className="flex flex-wrap gap-2">{crew.people?.map((x) => { const is = p.who.includes(x.id); return <Btn key={x.id} on={is} className={`${small} !rounded-full`} onClick={() => change({ k: "take", problem: p.id, person: x.id, on: !is })}>{x.name}</Btn>; })}</div>}
            {mode === "part" && <Part p={p} onDone={() => setMode(null)} />}
          </>}
        </div>
      )}
    </article>
  );
}

interface Found { id: string; code: string; ipn: string | null; name: string; unit: string; free: number; pieces: boolean }
/** Picks the part from Inventory, which takes it out of stock, or just writes its name down. */
function Part({ p, onDone }: { p: Problem; onDone: () => void }) {
  const { crew, change, online } = useCrew();
  const [q, setQ] = useState(""), [n, setN] = useState("1"), [got, setGot] = useState<Found | null>(null), [list, setList] = useState<Found[]>([]);
  const search = crew.can.stock && online;
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => { if (!search || got || q.trim().length < 2) return setList([]); rpc<Found[]>("sct_find_parts", { p_q: q }).then((r) => { if (on) setList(r); }).catch(() => { if (on) setList([]); }); }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [q, got, search]);
  const qty = Number(n.replace(",", ".")), stock = !!got && !got.pieces;
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim() && qty > 0) { change({ k: "part", problem: p.id, part: got?.id ?? null, name: got?.name ?? q.trim(), qty, stock }); onDone(); } }}>
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
        <label className="grid gap-1"><span className={lbl}>Part</span><input autoFocus className={field} maxLength={200} value={q} onChange={(e) => { setQ(e.target.value); setGot(null); }} placeholder={search ? "Name or part number" : "What you used"} /></label>
        <label className="grid gap-1"><span className={lbl}>How many</span><input inputMode="decimal" className={field} value={n} onChange={(e) => setN(e.target.value)} /></label>
      </div>
      {list.length > 0 && !got && <ul className="m-0 grid max-h-64 list-none gap-1 overflow-y-auto p-0">{list.map((x) => <li key={x.id}><button type="button" className="w-full rounded-xl border border-[color:var(--p-border-strong)] px-3 py-2 text-left" onClick={() => { setGot(x); setQ(x.name); }}><b className="break-words">{x.name}</b> <span className={`text-sm ${muted}`}>{x.ipn ?? x.code} · {x.free} free</span></button></li>)}</ul>}
      <p className={`mb-0 text-sm ${muted}`}>{stock ? `Saving this takes ${n || "0"} out of Inventory. ${got!.free} free now.` : got ? "Inventory tracks this one as pieces, so take it out in Inventory too." : crew.can.stock ? (online ? "Pick it from the list to take it out of Inventory, or just write what you used." : "With no connection you can write it down. Take it out of Inventory later.") : "This only writes it down. Taking parts out of Inventory needs Add and take there."}</p>
      <Btn main type="submit" disabled={!q.trim() || !(qty > 0)}>Save the part</Btn>
    </form>
  );
}

/** Puts problems on a Tasks board, for after the event. Tasks lives in the portal, so this needs a connection. */
function ToTasks({ list, title }: { list: Problem[]; title: string }) {
  const { online, sync, waiting } = useCrew();
  const [boards, setBoards] = useState<{ id: string; name: string }[] | null>(null), [board, setBoard] = useState(""), [pick, setPick] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null), [busy, setBusy] = useState(false);
  const start = async () => { setMsg(null); try { const b = await rpc<{ id: string; name: string }[]>("sct_crew_boards"); setBoards(b); setBoard(b[0]?.id ?? ""); setPick(list.map((p) => p.id)); } catch (e) { setMsg({ text: errMsg(e), bad: true }); } };
  const go = async () => {
    setBusy(true); setMsg(null);
    let ideas = 0, n = 0;
    try {
      for (const p of list.filter((x) => pick.includes(x.id))) { const r = await rpc<{ idea?: boolean }>("sct_problem_task", { p_problem: p.id, p_board: board }); n++; if (r.idea) ideas++; }
      setMsg({ text: `✓ ${n} added to Tasks${ideas ? " as ideas, which someone who runs that board has to accept" : ""}.` }); setBoards(null);
    } catch (e) { setMsg({ text: `${n ? `${n} added. ` : ""}${errMsg(e)}`, bad: true }); }
    setBusy(false); await sync();
  };
  return (
    <section className={box}>
      <div className="flex flex-wrap items-center justify-between gap-3"><b className="min-w-0 flex-1 basis-40 text-lg">{title}</b>{!boards && <Btn className={small} disabled={!online || waiting > 0} onClick={start}>Put on Tasks…</Btn>}</div>
      {!online && <p className={`mb-0 text-sm ${muted}`}>This needs a connection.</p>}
      {boards && !boards.length && <p className="mb-0">You can&apos;t see any Tasks boards. Ask a mentor to add them.</p>}
      {boards && boards.length > 0 && (
        <div className="mt-3 grid gap-3">
          <label className="grid gap-1"><span className={lbl}>Board</span><select className={field} value={board} onChange={(e) => setBoard(e.target.value)}>{boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <div className="grid gap-1">{list.map((p) => <label key={p.id} className="flex min-h-[44px] items-center gap-3"><input type="checkbox" className="size-6 shrink-0" checked={pick.includes(p.id)} onChange={() => setPick(pick.includes(p.id) ? pick.filter((x) => x !== p.id) : [...pick, p.id])} /><span className="min-w-0 break-words">{p.title}</span></label>)}</div>
          <div className="flex flex-wrap gap-2"><Btn main className={small} disabled={busy || !pick.length} onClick={go}>{busy ? "Adding…" : `Add ${pick.length} to Tasks`}</Btn><Btn className={small} onClick={() => setBoards(null)}>Cancel</Btn></div>
        </div>
      )}
      {msg && <div className="mt-3"><Note bad={msg.bad}>{msg.text}</Note></div>}
    </section>
  );
}
