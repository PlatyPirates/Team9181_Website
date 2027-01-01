"use client";
// The events a list is for: what's linked, a suggestion from the list's name, and a list to pick from.
// This sits inside the list's own form, so nothing here is a form or a submit button.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { dates, dayOf, linkKey, soundsLike, type EventLink } from "@/lib/checklists";
import { Sheet, inputCls, lateText, lbl, lineBtn, quiet, rowLine, solidBtn } from "./bits";

type When = "past" | "next" | "later";
async function loadEvents(when: When): Promise<EventLink[]> {
  const r = await fetch(`/api/checklists/events?when=${when}`);
  const d = (await r.json().catch(() => null)) as { events?: EventLink[]; error?: string } | null;
  if (!r.ok || !d?.events) throw new Error(d?.error ?? "Couldn't load the events. Check your connection and try again.");
  return d.events;
}
const dayText = (e: EventLink) => { const d = dates(e.start, e.end); return d.includes(" to ") ? d : dayOf(e.start); };

export function EventsPick({ value, onChange, name, note }: { value: EventLink[]; onChange: (v: EventLink[]) => void; /** What's typed as the list's name, to suggest from. */ name: string; note?: string }) {
  const [got, setGot] = useState<Partial<Record<When, EventLink[]>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [no, setNo] = useState<string[]>([]);
  const add = (when: When) => loadEvents(when).then((l) => { setErr(null); setGot((g) => ({ ...g, [when]: l })); }).catch((e: Error) => setErr(e.message));
  useEffect(() => {
    let live = true;
    loadEvents("next").then((l) => { if (live) setGot((g) => ({ ...g, next: l })); }).catch((e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, []);
  const events = useMemo(() => [...new Map([...(got.past ?? []), ...(got.next ?? []), ...(got.later ?? [])].map((e) => [linkKey(e), e])).values()], [got]);
  const typed = useDeferredValue(name);
  const ideas = useMemo(() => soundsLike(typed, got.next ?? [], value).filter((e) => !no.includes(linkKey(e))), [typed, got.next, value, no]);
  const put = (e: EventLink) => onChange([...value, e].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)));
  const take = (e: EventLink) => onChange(value.filter((x) => linkKey(x) !== linkKey(e)));
  return (
    <div className="grid gap-2" role="group" aria-label="Events it's for">
      <span className={lbl}>Events it&apos;s for</span>
      {value.length > 0 && <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">{value.map((e) => (
        <li key={linkKey(e)} className="inline-flex max-w-full items-center rounded-full bg-[color:var(--t-chip)] py-0.5 pl-3 text-[13px] font-semibold text-[color:var(--t-chip-text)]">
          <span className="min-w-0 break-words py-1">{e.title}, {dayText(e)}</span><button type="button" aria-label={`Unlink ${e.title}, ${dayText(e)}`} onClick={() => take(e)} className="min-h-9 shrink-0 px-3 text-base leading-none">×</button></li>))}</ul>}
      <div aria-live="polite" className="grid gap-2 empty:hidden">{ideas.map((e) => (
        <div key={linkKey(e)} className="flex flex-wrap items-center gap-2 rounded-xl bg-[color:var(--t-note)] p-3">
          <span className="min-w-0 flex-1 basis-48">Is this for <b className="break-words">{e.title}</b>, {dayText(e)}?</span>
          <button type="button" onClick={() => put(e)} className={`${solidBtn} min-h-10`}>Link it</button><button type="button" onClick={() => setNo((l) => [...l, linkKey(e)])} className={lineBtn}>No</button></div>))}</div>
      <button type="button" onClick={() => setOpen(true)} className={`${lineBtn} w-full sm:w-fit`}>{value.length ? "+ Add another event" : "+ Add an event"}</button>
      <span className={`text-[12.5px] ${quiet}`}>{note && value.length ? note : "From the Calendar or Team Events. The list shows up on each one. You can leave this empty."}</span>
      {open && <Picker events={got.next || got.past ? events : null} err={err} value={value} got={got} onLoad={add} onPick={(e) => (value.some((x) => linkKey(x) === linkKey(e)) ? take(e) : put(e))} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Picker({ events, err, value, got, onLoad, onPick, onClose }: { events: EventLink[] | null; err: string | null; value: EventLink[]; got: Partial<Record<When, EventLink[]>>; onLoad: (w: When) => Promise<void>; onPick: (e: EventLink) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<When | null>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = events?.filter((e) => { const t = `${e.title} ${dayText(e)}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  const more = (w: When, text: string) => !got[w] && <button type="button" disabled={busy !== null} onClick={() => { setBusy(w); onLoad(w).finally(() => setBusy(null)); }} className={`${lineBtn} w-full`}>{busy === w ? "Loading…" : text}</button>;
  return (
    <Sheet title="Pick events" onClose={onClose}>
      <div className="grid gap-3 text-sm">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} aria-label="Find an event" placeholder="Find an event" className={inputCls} />
        {err && <div role="alert" className={`font-semibold ${lateText}`}>{err}{!events && <button type="button" onClick={() => onLoad("next")} className="ml-2 underline">Try again</button>}</div>}
        {!events && !err && <p className={`!m-0 ${quiet}`}>Loading the events…</p>}
        {list && more("past", "Show the last 3 months")}
        {list && <ul className="m-0 max-h-[46vh] list-none overflow-y-auto rounded-xl border border-[color:var(--t-line)] p-0">
          {list.map((e) => { const on = value.some((x) => linkKey(x) === linkKey(e)); return (
            <li key={linkKey(e)} className={rowLine}><label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-[color:var(--p-hint-bg)]">
              <input type="checkbox" checked={on} onChange={() => onPick(e)} className="size-5 shrink-0 accent-[#15803d]" />
              <span className="min-w-0 flex-1"><b className="block break-words">{e.title}</b><span className={`text-[12.5px] ${quiet}`}>{dayText(e)} · {e.kind === "event" ? "Team Events" : "Calendar"}</span></span></label></li>); })}
          {!list.length && <li className={`p-4 ${quiet}`}>{q ? "No event matches that. Try earlier or later dates with the buttons here." : "Nothing coming up in the next 4 months."}</li>}
        </ul>}
        {list && more("later", "Show later ones")}
        <button type="button" onClick={onClose} className={`${solidBtn} min-h-12 w-full text-base`}>{value.length ? `Done (${value.length} linked)` : "Done"}</button>
      </div>
    </Sheet>
  );
}
