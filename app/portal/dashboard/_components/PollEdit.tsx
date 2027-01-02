"use client";
// Changing a quick poll: the form, what changed (for everyone), and every earlier version (for Leads).
import { useEffect, useRef, useState } from "react";
import { errMsg, rpc } from "@/lib/dashboard-client";
import { POLLS_CHANGED, dayWords, pollChanges, whenText, type PollData, type PollShot } from "@/lib/dashboard";
import { usePics } from "@/lib/poll-pics";
import { Confirm, Sheet, btnGhost, errorBox, muted, toast } from "@/app/portal/inventory/_components/ui";
import { solidBtn } from "@/components/portal/look";
import { F, field } from "./forms";
import { Answers, LookPick, line, sendLines, type Line } from "./PollAnswers";

export interface PollWindow { k: "edit" | "log"; p: Pick<PollData, "id" | "q" | "o" | "ids" | "n" | "rev" | "over" | "x" | "look"> }
type Answer = { same?: boolean; done?: boolean; looks?: boolean; lose?: { t: string; n: number }[] };
const votes = (n: number) => `${n} ${n === 1 ? "vote" : "votes"}`;
const stamp = (iso: string) => { const y = new Date(iso).getFullYear(); return `${whenText(iso, false)}${y === new Date().getFullYear() ? "" : ` (${y})`}`; };

/** The window behind "Edit" and "Edit history". It takes the place of the window it was opened from. */
export function PollSheet({ open, onClose, onDone }: { open: PollWindow; onClose: () => void; onDone: () => void }) {
  // Sheet moves the focus whenever onClose changes, so it gets one that never does.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  const [shut] = useState(() => () => close.current());
  const done = () => { onDone(); window.dispatchEvent(new Event(POLLS_CHANGED)); };
  return open.k === "edit" ? <EditPoll p={open.p} onClose={shut} onDone={done} /> : <PollLog p={open.p} onClose={shut} onDone={done} />;
}

/** "3 votes for Tacos" has to go: says so before it happens. */
function Lose({ lose, label, busy, onYes, onNo }: { lose: { t: string; n: number }[]; label: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Confirm title="Take these votes off?" confirmLabel={label} busy={busy} onCancel={onNo} onConfirm={onYes}>
      <ul className="m-0! grid gap-1">{lose.map((x) => <li key={x.t} className="[overflow-wrap:anywhere]"><b>{votes(x.n)}</b> for &quot;{x.t}&quot;</li>)}</ul>
      <p className="m-0! mt-2!">The people who picked {lose.length > 1 ? "these" : "this"} are told it&apos;s gone. Nobody&apos;s vote moves to another answer.</p>
    </Confirm>
  );
}

function EditPoll({ p, onClose, onDone }: { p: PollWindow["p"]; onClose: () => void; onDone: () => void }) {
  const [was] = useState(() => p.o.map((t, i) => ({ id: p.ids?.[i] ?? i + 1, t, n: p.n?.[i] ?? 0, ...p.x?.[i] }))), [rev] = useState(p.rev ?? 0);
  // Words that only say the date are left out, so they follow when the date changes.
  const [q, setQ] = useState(p.q), [o, setO] = useState<Line[]>(() => was.map((x) => line({ id: x.id, t: x.d && dayWords(x.d) === x.t ? "" : x.t, d: x.d, img: x.img }))), [look, setLook] = useState(p.look ?? null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [lose, setLose] = useState<Answer["lose"]>(undefined);
  const save = async (ok: boolean) => {
    setBusy(true); setErr("");
    try {
      const r = await rpc<Answer>("dash_poll_edit", { p_poll: p.id, p: { q, look, o: await sendLines(p.id, o, setO) }, p_rev: rev, p_ok: ok });
      if (r.lose) setLose(r.lose);
      else { if (r.done || r.looks) { toast({ text: r.done ? "Changed. The poll now says it was edited." : "Changed how the poll looks." }); onDone(); } onClose(); return; }
    } catch (e) { setLose(undefined); setErr(errMsg(e)); }
    setBusy(false);
  };
  const hint = (x: Line) => {
    const old = was.find((w) => w.id === x.id), now = x.t.trim() || (x.d ? dayWords(x.d) : "");
    return !!old?.n && (old.t !== now || (old.d ?? "") !== (x.d ?? "")) && <p className={`m-0! mt-1.5! text-xs ${muted}`}>Its {votes(old.n)} will count for what it says now. If this is a different answer, remove it and add a new one.</p>;
  };
  return (
    <>
      <Sheet title="Edit poll" onClose={onClose}>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(false); }}>
          <F label="Question"><input value={q} onChange={(e) => setQ(e.target.value)} required maxLength={200} className={field} /></F>
          <Answers value={o} set={setO} hint={hint} />
          <LookPick label="How it looks" first="Automatic" value={look} set={setLook} note="Automatic: tiles when an answer has a picture or a date, otherwise a list." />
          <p className={`m-0! text-xs ${muted}`}>{p.over ? "This poll has closed, so this changes the record. " : ""}Everyone who sees the poll can see that it was edited and what changed, unless it&apos;s only how it looks. Leads can see who did it and put it back.</p>
          {err && <p role="alert" className={errorBox}>{err}</p>}
          <button type="submit" disabled={busy} className={solidBtn}>{busy ? "Saving…" : "Save changes"}</button>
        </form>
      </Sheet>
      {lose && <Lose lose={lose} label="Save and take off" busy={busy} onNo={() => setLose(undefined)} onYes={() => save(true)} />}
    </>
  );
}

/** What's different between two versions, one line each. With votes, it says how many an answer had when it was taken off. */
export function Changes({ before, after }: { before: PollShot; after: PollShot }) {
  const c = pollChanges(before, after), row = "[overflow-wrap:anywhere]", urls = usePics([...c.pics.flatMap((x) => [x.was, x.is]), ...c.added.map((x) => x.img), ...c.gone.map((x) => x.img)]);
  // eslint-disable-next-line @next/next/no-img-element -- a private file
  const pic = (path?: string) => (path && urls[path] ? <img src={urls[path]} alt="" className="inline-block size-[2.6em] rounded object-cover align-middle" /> : path ? "a picture" : "none");
  const also = (x: { t: string; d?: string; img?: string }) => <>{x.d && x.t !== dayWords(x.d) ? ` (${dayWords(x.d)})` : ""}{x.img && <> {pic(x.img)}</>}</>;
  const swap = (a: string, b: string) => <><s className="opacity-75">{a}</s> <span aria-label="changed to">→</span> <b>{b}</b></>;
  return (
    <ul className="m-0! grid gap-[0.2em]">
      {c.q && <li className={row}>Question: {swap(c.q[0], c.q[1])}</li>}
      {c.words.map(([a, b], i) => <li key={`w${i}`} className={row}>Answer: {swap(a, b)}</li>)}
      {c.dates.map((x, i) => <li key={`d${i}`} className={row}>Date of {x.t}: {swap(x.was ? dayWords(x.was) : "none", x.is ? dayWords(x.is) : "none")}</li>)}
      {c.pics.map((x, i) => <li key={`p${i}`} className={row}>Picture of {x.t}: {pic(x.was)} <span aria-label="changed to">→</span> {pic(x.is)}</li>)}
      {c.added.map((x, i) => <li key={`a${i}`} className={row}>Added: <b>{x.t}</b>{also(x)}</li>)}
      {c.gone.map((x, i) => <li key={`g${i}`} className={row}>Removed: <s className="opacity-75">{x.t}</s>{also(x)}{x.n ? ` (${votes(x.n)} taken off)` : ""}</li>)}
      {c.order && <li className={row}>New order: {c.order.join(", ")}</li>}
    </ul>
  );
}

/** "Edited" under the question. Press it to see the latest change. */
export function EditedTag({ p, tv }: { p: PollData; tv: boolean }) {
  const [open, setOpen] = useState(false), [got, setGot] = useState<{ at: string; before: PollShot; after: PollShot } | null>(null), [err, setErr] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    rpc<typeof got>("dash_poll_change", { p_poll: p.id }).then((d) => { if (live) { setGot(d); setErr(""); } }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [open, p.id, p.rev]);
  const pill = "inline-block rounded-full border border-[color:var(--p-border-strong)] px-[0.7em] py-[0.1em] text-[0.8em] text-[color:var(--p-text-muted)]";
  if (tv) return <span className={`${pill} mt-[0.25em]`}>Edited</span>;
  return (
    <div className="mt-[0.25em]">
      <button type="button" aria-expanded={open} title="See what changed" className={`${pill} hover:border-[#7c3aed]`} onClick={() => setOpen(!open)}>Edited {open ? "▴" : "▾"}</button>
      {open && <div className="mt-[0.3em] rounded-[0.5em] bg-[color:var(--p-hint-bg)] px-[0.7em] py-[0.5em] text-[0.88em]">
        {err ? <span role="alert">{err}</span> : got ? <><span className={`mb-[0.2em] block ${muted}`}>Last changed {stamp(got.at)}</span><Changes before={got.before} after={got.after} /></> : <span role="status">Loading…</span>}
      </div>}
    </div>
  );
}

interface Log { rev: number; at: string; by: string | null; edits: { rev: number; at: string; by: string | null; note: string | null; before: PollShot; after: PollShot }[] }
function PollLog({ p, onClose, onDone }: { p: PollWindow["p"]; onClose: () => void; onDone: () => void }) {
  const [got, setGot] = useState<Log | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(-1), [lose, setLose] = useState<{ to: number; list: { t: string; n: number }[] } | null>(null), [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    rpc<Log>("dash_poll_history", { p_poll: p.id }).then((d) => { if (live) setGot(d); }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [p.id, turn]);
  const back = async (to: number, ok: boolean) => {
    setBusy(to); setErr("");
    try {
      const r = await rpc<Answer>("dash_poll_revert", { p_poll: p.id, p_to: to, p_rev: got!.rev, p_ok: ok });
      if (r.lose) setLose({ to, list: r.lose });
      else { setLose(null); toast({ text: `Version ${to + 1} is back.` }); onDone(); setTurn((t) => t + 1); }
    } catch (e) { setLose(null); setErr(errMsg(e)); }
    setBusy(-1);
  };
  const first = got?.edits.at(-1)?.before, now = got?.edits[0]?.after;
  const all = got && first ? [...got.edits.map((e) => ({ rev: e.rev, at: e.at, by: e.by, note: e.note, shot: e.after, before: e.before as PollShot | null })), { rev: 0, at: got.at, by: got.by, note: null, shot: first, before: null }] : [];
  // A version that says the same as the poll does now has nothing to put back.
  const same = (s: PollShot) => !!now && s.q === now.q && JSON.stringify(s.o.map((x) => [x.id, x.t, x.d, x.img])) === JSON.stringify(now.o.map((x) => [x.id, x.t, x.d, x.img]));
  return (
    <>
      <Sheet title="Edit history" onClose={onClose}>
        <div data-noswipe className="grid gap-3 text-sm">
          {err && <p role="alert" className={errorBox}>{err}</p>}
          {!got && !err && <p role="status" className={muted}>Loading…</p>}
          {got && !got.edits.length && <p className={muted}>This poll hasn&apos;t been changed.</p>}
          <ol className="m-0! list-none divide-y divide-[color:var(--p-border)] p-0!">{all.map((v) => (
            <li key={v.rev} className="grid gap-2 py-4 first:pt-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0"><b>Version {v.rev + 1}{v.rev === got!.rev ? " (now)" : ""}</b><span className={`block text-xs ${muted}`}>{v.before ? "Changed" : "Started"} by {v.by ?? "a past member"}, {stamp(v.at)}{v.note ? ` · ${v.note}` : ""}</span></span>
                {v.rev !== got!.rev && (same(v.shot) ? <span className={`text-xs ${muted}`}>Same as now</span> : <button type="button" disabled={busy >= 0} className={btnGhost} onClick={() => back(v.rev, false)}>{busy === v.rev ? "Putting back…" : "Put back"}</button>)}
              </div>
              {v.before && <div className="rounded-lg bg-[color:var(--p-hint-bg)] px-3 py-2"><Changes before={v.before} after={v.shot} /></div>}
              <div className="[overflow-wrap:anywhere]"><b>{v.shot.q}</b><span className={`block ${muted}`}>{v.shot.o.map((x) => x.t).join(" / ")}</span></div>
            </li>
          ))}</ol>
          {!!got?.edits.length && <p className={`m-0! text-xs ${muted}`}>Putting a version back is a change too, so nothing here is lost. Votes that were taken off come back with their answer, unless that person voted again since.</p>}
        </div>
      </Sheet>
      {lose && <Lose lose={lose.list} label="Put back and take off" busy={busy >= 0} onNo={() => setLose(null)} onYes={() => back(lose.to, true)} />}
    </>
  );
}
