"use client";
// Writing a poll's answers: words, a date or a picture on each, and their order. Used by "New poll" and "Edit poll".
import { useEffect, useRef, useState } from "react";
import { POLL_LOOKS, dayWords, type PollExtra, type PollLook } from "@/lib/dashboard";
import { errMsg } from "@/lib/dashboard-client";
import { addPollPic, usePics } from "@/lib/poll-pics";
import { btnSmall, monoLabel, muted } from "@/app/portal/inventory/_components/ui";
import { F, field } from "./forms";

/** One answer being written. `file` is a picture that hasn't been sent yet, `show` its address on this device. */
export interface Line { key: number; id: number | null; t: string; d?: string; img?: string; file?: File; show?: string }
let keys = 0;
export const line = (x: Partial<Line> = {}): Line => ({ key: ++keys, id: null, t: "", ...x });

/** Sends the new pictures up, and gives back the answers as the database wants them. Words that only repeat the date are left to the database. */
export async function sendLines(poll: string, lines: Line[], keep: (l: Line[]) => void): Promise<({ id: number | null; t: string } & PollExtra)[]> {
  let all = lines;
  for (const x of lines) if (x.file) {
    const img = await addPollPic(poll, x.file).catch((e) => { throw new Error(`The picture for "${x.t || (x.d ? dayWords(x.d) : "an answer")}" didn't go up. ${errMsg(e)}`); });
    // Kept as it goes, so trying again doesn't send the same picture twice.
    all = all.map((y) => (y.key === x.key ? { ...y, img, file: undefined } : y)); keep(all);
  }
  return all.map(({ id, t, d, img }) => ({ id, t: t.trim(), ...(d ? { d } : {}), ...(img ? { img } : {}) }));
}

export function Answers({ value, set, hint }: { value: Line[]; set: (l: Line[]) => void; hint?: (l: Line) => React.ReactNode }) {
  const urls = usePics(value.map((x) => x.img)), pick = useRef<HTMLInputElement>(null), [target, setTarget] = useState(0), made = useRef<string[]>([]);
  useEffect(() => { const m = made.current; return () => m.forEach((u) => URL.revokeObjectURL(u)); }, []);
  const change = (key: number, p: Partial<Line>) => set(value.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (i: number, by: number) => { const c = [...value]; [c[i], c[i + by]] = [c[i + by], c[i]]; set(c); };
  const day = (x: Line, d: string, time: string) => change(x.key, { d: d ? (time ? `${d}T${time}` : d) : "" });
  return (
    <fieldset className="grid gap-3"><legend className={`mb-1.5 ${monoLabel}`}>Answers</legend>
      <input ref={pick} type="file" accept="image/*" hidden aria-label="Picture file" onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = "";
        if (!file) return;
        const show = URL.createObjectURL(file); made.current.push(show);
        change(target, { file, show, img: undefined });
      }} />
      {value.map((x, i) => {
        const name = `answer ${i + 1}`, pic = x.show ?? (x.img ? urls[x.img] : undefined), has = !!x.file || !!x.img, [d = "", time = ""] = (x.d ?? "").split("T");
        return (
          <div key={x.key} className="rounded-lg border border-[color:var(--p-border)] p-2">
            <div className="flex gap-1.5">
              <input value={x.t} onChange={(e) => change(x.key, { t: e.target.value })} required={!x.d && (i < 2 || has || x.id !== null)} maxLength={80} placeholder={x.d ? dayWords(x.d) : ""} aria-label={`Answer ${i + 1}`} className={`${field} min-w-0 flex-1`} />
              <button type="button" className={btnSmall} disabled={!i} aria-label={`Move ${name} up`} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className={btnSmall} disabled={i === value.length - 1} aria-label={`Move ${name} down`} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className={btnSmall} disabled={value.length <= 2} aria-label={`Remove ${name}`} onClick={() => set(value.filter((y) => y !== x))}>×</button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private file, or one that's only on this device */}
              {pic && <img src={pic} alt="" className="size-10 rounded object-cover" />}
              <button type="button" className={btnSmall} aria-label={`${has ? "Change" : "Add a"} picture for ${name}`} onClick={() => { setTarget(x.key); pick.current?.click(); }}>{has ? "Change picture" : "+ Picture"}</button>
              {has && <button type="button" className={btnSmall} aria-label={`Take the picture off ${name}`} onClick={() => change(x.key, { file: undefined, show: undefined, img: undefined })}>No picture</button>}
              {x.d === undefined ? <button type="button" className={btnSmall} aria-label={`Add a date to ${name}`} onClick={() => change(x.key, { d: "" })}>+ Date</button> : <>
                <input type="date" value={d} onChange={(e) => day(x, e.target.value, time)} aria-label={`Date for ${name}`} className={`${field} w-auto! flex-1 basis-32`} />
                <input type="time" value={time} disabled={!d} onChange={(e) => day(x, d, e.target.value)} aria-label={`Time for ${name} (optional)`} className={`${field} w-auto! flex-1 basis-24`} />
                <button type="button" className={btnSmall} aria-label={`Take the date off ${name}`} onClick={() => change(x.key, { d: undefined })}>No date</button></>}
            </div>
            {hint?.(x)}
          </div>
        );
      })}
      {value.length < 8 && <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btnSmall} onClick={() => set([...value, line()])}>+ Add an answer</button>
        <button type="button" className={btnSmall} onClick={() => {
          // The next day after the last one, which is what a list of dates usually wants.
          const last = value.findLast((x) => x.d)?.d, next = last ? `${new Date(Date.parse(`${last.slice(0, 10)}T00:00Z`) + 86_400_000).toISOString().slice(0, 10)}${last.slice(10)}` : "", empty = value.find((x) => x.id === null && !x.t && !x.d && !x.file && !x.img);
          set(empty ? value.map((x) => (x === empty ? { ...x, d: next } : x)) : [...value, line({ d: next })]);
        }}>+ Add a date</button>
      </div>}
      <p className={`m-0! text-xs ${muted}`}>With a date, the words are optional.</p>
    </fieldset>
  );
}

/** How it's laid out. `first` is the choice that leaves it open. */
export function LookPick({ value, set, label, first, note }: { value?: PollLook | null; set: (v: PollLook | null) => void; label: string; first: string; note?: string }) {
  return <F label={label} note={note}><select value={value ?? ""} onChange={(e) => set((e.target.value || null) as PollLook | null)} className={field}><option value="">{first}</option>{POLL_LOOKS.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></F>;
}
