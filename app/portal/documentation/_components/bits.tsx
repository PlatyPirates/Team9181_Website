"use client";
// Small pieces the Documentation pages share.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { SUBTEAMS } from "@/lib/profile";
import { AUDIENCES, DOC_BUCKET, SECTIONS, TYPES, ago, badgeOf, checkState, rowHref, label, seasonLabel, seasonNow, today, type DocRow, type EventRef } from "@/lib/docs";
import { viewUrls } from "@/lib/files-client";
import { errMsg, rpc } from "@/lib/inventory-client";
import { useDocs } from "./shell";
import { btnCta, btnGhost, chip, inputCls, lbl, linkBtn, muted, okText, oldText, waitText } from "./ui";

export const Badge = ({ d }: { d: { kind: string; mime?: string | null; name?: string | null } }) => {
  const b = badgeOf(d);
  return <span className="inline-block w-[46px] shrink-0 rounded-[5px] py-1 text-center font-mono text-[10.5px] font-bold leading-none tracking-[0.03em] text-white" style={{ background: b.color }}>{b.text}</span>;
};

export function CheckMark({ d }: { d: Parameters<typeof checkState>[0] }) {
  const s = checkState(d);
  return s && <span className={`whitespace-nowrap text-[12.5px] font-semibold ${{ ok: okText, wait: waitText, old: oldText }[s.tone]}`}>{s.tone === "ok" && "✓ "}{s.text}</span>;
}

/** The sentence a search matched, with the words marked. */
export function Hit({ text }: { text: string }) {
  return <>{text.split(/⟦|⟧/).map((t, i) => (i % 2 ? <mark key={i} className="rounded-[3px] bg-[#f2d98c] px-0.5 text-[#221d1b]">{t}</mark> : t))}</>;
}

export function Star({ d, onChange }: { d: Pick<DocRow, "id" | "star" | "title">; onChange?: (on: boolean) => void }) {
  const [on, setOn] = useState(d.star);
  const flip = async () => {
    setOn(!on); onChange?.(!on);
    try { await rpc("doc_star", { p_id: d.id, p_on: !on }); } catch { setOn(on); onChange?.(on); }
  };
  return <button type="button" aria-pressed={on} aria-label={`Star ${d.title}`} onClick={flip} className={`grid size-9 shrink-0 place-items-center text-xl leading-none ${on ? "text-[#c9a24b]" : "text-[color:var(--t-dash)] hover:text-[#c9a24b]"}`}>{on ? "★" : "☆"}</button>;
}

/** What goes under a doc's title: its type or topics, owner and season. */
export function useMeta() {
  const { topic } = useDocs();
  return {
    topics: (d: DocRow) => d.topics.map((t) => topic(t)?.name).filter(Boolean).join(", "),
    site: (d: DocRow) => { if (d.lesson) return d.lesson.path ? `Training: ${d.lesson.title}` : "Training"; try { return d.kind === "link" && d.url ? new URL(d.url).hostname.replace(/^www\./, "") : null; } catch { return null; } },
  };
}

export const dot = (...a: (string | null | undefined | false)[]) => a.filter(Boolean).join(" · ");

/** One doc in a list. The whole line opens it. */
export function DocLine({ d, sub, right, star = true }: { d: DocRow; sub: ReactNode; right?: ReactNode; star?: boolean }) {
  return (
    <li className="relative flex min-h-[58px] items-center gap-3 border-b border-[color:var(--t-row-line)] px-3.5 py-2.5 last:border-b-0 hover:bg-[color:var(--p-hint-bg)]">
      <Badge d={d} />
      <div className="min-w-0 flex-1">
        <Link href={rowHref(d)} className="block break-words text-[14.5px] font-semibold leading-snug text-[color:var(--p-text)]! no-underline after:absolute after:inset-0 hover:underline">{d.title}</Link>
        <div className="truncate text-[12.5px] text-[color:var(--t-muted)]">{sub}</div>
        {right && <div className="sm:hidden">{right}</div>}
      </div>
      {right && <div className="hidden shrink-0 sm:block">{right}</div>}
      {star && <span className="relative z-[1] -my-1.5 -mr-2"><Star d={d} /></span>}
    </li>
  );
}

export function Recent({ d }: { d: DocRow }) {
  const m = useMeta();
  return <DocLine d={d} star={false} sub={dot(m.topics(d), d.lesson && m.site(d), `${d.kind === "link" ? "added" : "changed"} ${ago(d.changed)}${d.by ? ` by ${d.by}` : ""}`)} right={<CheckMark d={d} />} />;
}

// ---------------------------------------------------------------- pictures
/** View links for pictures. Ones in Drive already come with an address; ones still in Supabase are asked for together. */
export function useUrls(paths: (string | null | undefined)[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.filter((p) => p && !p.startsWith("/")).join("|");
  useEffect(() => {
    if (!key) return;
    let live = true;
    viewUrls(DOC_BUCKET, key.split("|")).then((u) => live && setUrls((o) => ({ ...o, ...u })), () => undefined);
    return () => { live = false; };
  }, [key]);
  return { ...urls, ...Object.fromEntries(paths.filter((p): p is string => !!p?.startsWith("/")).map((p) => [p, p])) };
}

// ---------------------------------------------------------------- labels
export const Lab = ({ text, hint, children, htmlFor }: { text: string; hint?: string; children: ReactNode; htmlFor?: string }) => (
  <div><label htmlFor={htmlFor} className={`${lbl} mb-1 block`}>{text}</label>{children}{hint && <p className="!mb-0 mt-1 text-xs text-[color:var(--t-muted)]">{hint}</p>}</div>
);

/** Topics as chips with a list to add more. */
export function TopicPick({ value, onChange, id }: { value: string[]; onChange: (v: string[]) => void; id?: string }) {
  const { tops, under, topicPath } = useDocs();
  const opt = (tid: string, name: string) => <option key={tid} value={tid} disabled={value.includes(tid)}>{name}</option>;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((t) => <span key={t} className={chip}><span className="truncate">{topicPath(t)}</span><button type="button" aria-label={`Remove ${topicPath(t)}`} onClick={() => onChange(value.filter((x) => x !== t))} className="-mr-1 px-1 text-sm leading-none">×</button></span>)}
      <select id={id} aria-label={id ? undefined : "Add a topic"} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} className={`${inputCls} !w-auto min-w-0 max-w-full !py-1.5 text-sm`}>
        <option value="">{value.length ? "Add another topic" : "Pick a topic"}</option>
        {tops.flatMap((t) => [opt(t.id, t.name), ...under(t.id).map((u) => opt(u.id, `\u00a0\u00a0\u00a0${t.name} › ${u.name}`))])}
      </select>
    </div>
  );
}

/** Words as chips: type one and press Enter or a comma. */
export function WordsPick({ value, onChange, placeholder, suggest = [], id }: { value: string[]; onChange: (v: string[]) => void; placeholder: string; suggest?: string[]; id?: string }) {
  const [text, setText] = useState("");
  const list = useId();
  const add = (s: string) => {
    const more = s.split(",").map((x) => x.trim().slice(0, 40)).filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i && !value.some((v) => v.toLowerCase() === x.toLowerCase()));
    if (more.length) onChange([...value, ...more].slice(0, 30));
    setText("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((t) => <span key={t} className={chip}><span className="truncate">{t}</span><button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="-mr-1 px-1 text-sm leading-none">×</button></span>)}
      <input id={id} list={suggest.length ? list : undefined} value={text} placeholder={placeholder} maxLength={200} className={`${inputCls} !w-40 min-w-0 flex-1 !py-1.5 text-sm`}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(text); } if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1)); }} onBlur={() => add(text)} />
      {suggest.length > 0 && <datalist id={list}>{suggest.filter((s) => !value.includes(s)).slice(0, 100).map((s) => <option key={s} value={s} />)}</datalist>}
    </div>
  );
}

export function PeoplePick({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { boot } = useDocs();
  const name = (id: string) => boot.people.find((p) => p.id === id)?.name ?? "Someone who left";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((p) => <span key={p} className={chip}>{name(p)}<button type="button" aria-label={`Remove ${name(p)}`} onClick={() => onChange(value.filter((x) => x !== p))} className="-mr-1 px-1 text-sm leading-none">×</button></span>)}
      <select aria-label="Also let someone in" value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} className={`${inputCls} !w-auto min-w-0 max-w-full !py-1.5 text-sm`}>
        <option value="">Add a person</option>
        {boot.people.filter((p) => !value.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}{p.role === "student" ? "" : ` (${p.role})`}</option>)}
      </select>
    </div>
  );
}

export function seasonOptions(have: number[]): number[] {
  const now = seasonNow();
  return [...new Set([now + 1, now, now - 1, now - 2, now - 3, ...have])].filter((y) => y >= 2015).sort((a, b) => b - a);
}
export function SeasonPick({ value, onChange, id, any = "Not set" }: { value: number | null; onChange: (v: number | null) => void; id?: string; any?: string }) {
  const { boot } = useDocs();
  return (
    <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} className={inputCls}>
      <option value="">{any}</option><option value="0">Every season</option>
      {seasonOptions([...boot.seasons, ...(value ? [value] : [])]).map((y) => <option key={y}>{y}</option>)}
    </select>
  );
}

let events: Promise<EventRef[]> | null = null;
export function EventPick({ value, onChange, id, any = "None" }: { value: EventRef | null; onChange: (v: EventRef | null) => void; id?: string; any?: string }) {
  const [list, setList] = useState<EventRef[]>(value ? [value] : []);
  const load = () => { events ??= rpc<EventRef[]>("doc_events"); events.then((l) => setList(value && !l.some((e) => e.id === value.id) ? [value, ...l] : l), () => { events = null; }); };
  useEffect(() => { load(); }, []);  // eslint-disable-line react-hooks/exhaustive-deps -- once is enough; the picked event is added if it's missing
  return (
    <select id={id} value={value?.id ?? ""} onChange={(e) => onChange(list.find((x) => x.id === e.target.value) ?? null)} className={inputCls}>
      <option value="">{any}</option>
      {list.map((e) => <option key={e.id} value={e.id}>{e.title} ({new Date(e.at).toLocaleDateString("en-US", { month: "short", year: "numeric" })})</option>)}
    </select>
  );
}

export interface Labels { type: string | null; topics: string[]; season: number | null; subteam: string | null; tags: string[]; aliases: string[]; owner: string | null; check_by: string | null; audience: string | null; people?: string[]; event: EventRef | null; section: string | null; day: string | null }
export const blankLabels = (me: string | null = null): Labels => ({ type: null, topics: [], season: null, subteam: null, tags: [], aliases: [], owner: me, check_by: null, audience: null, event: null, section: null, day: null });
/** Labels the way doc_label() reads them. */
export const labelArgs = ({ event, ...l }: Labels) => ({ ...l, event: event?.id ?? null });

/** Every label a doc can have. Topic, type and season show; the rest is one click away. */
export function LabelForm({ value, onChange, inherits, start = false }: { value: Labels; onChange: (v: Labels) => void; /** Who sees its Drive folder. A doc can only be stricter. */ inherits?: string | null; start?: boolean }) {
  const { boot } = useDocs();
  const [more, setMore] = useState(start);
  const id = useId();
  const set = <K extends keyof Labels>(k: K, v: Labels[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="space-y-4">
      <Lab text="Topics" htmlFor={`${id}t`}><TopicPick id={`${id}t`} value={value.topics} onChange={(v) => set("topics", v)} /></Lab>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Lab text="Type" htmlFor={`${id}y`}><select id={`${id}y`} value={value.type ?? ""} onChange={(e) => set("type", e.target.value || null)} className={inputCls}><option value="">Not set</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Lab>
        <Lab text="Season" htmlFor={`${id}s`}><SeasonPick id={`${id}s`} value={value.season} onChange={(v) => set("season", v)} /></Lab>
        <Lab text="Sub-team" htmlFor={`${id}b`}><select id={`${id}b`} value={value.subteam ?? ""} onChange={(e) => set("subteam", e.target.value || null)} className={inputCls}><option value="">None</option>{SUBTEAMS.map((s) => <option key={s}>{s}</option>)}</select></Lab>
      </div>
      {(value.type === "notebook" || value.type === "log") && <Lab text="Day of the work" htmlFor={`${id}d`} hint={value.type === "log" ? "Where it goes in the Captain's Log. Without one, it's the day the page was made." : "Where it goes in the notebook."}><input id={`${id}d`} type="date" max={today()} value={value.day ?? ""} onChange={(e) => set("day", e.target.value || null)} className={`${inputCls} sm:!w-1/3`} /></Lab>}
      <Lab text="Tags" htmlFor={`${id}g`}><WordsPick id={`${id}g`} value={value.tags} onChange={(v) => set("tags", v)} placeholder="CAN, bumpers" suggest={boot.tags} /></Lab>
      {!more ? <button type="button" className={`${linkBtn} text-sm`} onClick={() => setMore(true)}>More labels: also called, owner, who can see it, event</button> : (
        <>
          <Lab text="Also called" htmlFor={`${id}a`} hint="Other words people might search for, such as PDH for the power distribution hub."><WordsPick id={`${id}a`} value={value.aliases} onChange={(v) => set("aliases", v)} placeholder="Add another name" /></Lab>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Lab text="Owner" htmlFor={`${id}o`} hint="Who keeps it right."><select id={`${id}o`} value={value.owner ?? ""} onChange={(e) => set("owner", e.target.value || null)} className={inputCls}><option value="">Nobody</option>{boot.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Lab>
            <Lab text="Check by" htmlFor={`${id}c`} hint="When someone should look at it again."><input id={`${id}c`} type="date" value={value.check_by ?? ""} onChange={(e) => set("check_by", e.target.value || null)} className={inputCls} /></Lab>
            <Lab text="Who can see it" htmlFor={`${id}w`} hint={inherits && inherits !== "everyone" ? `Its Drive folder is for ${label(AUDIENCES, inherits).toLowerCase()}. This can only make it stricter.` : undefined}>
              <select id={`${id}w`} value={value.audience ?? ""} onChange={(e) => set("audience", e.target.value || null)} className={inputCls}><option value="">{inherits ? "Same as its folder" : "Everyone"}</option>{Object.entries(AUDIENCES).filter(([k]) => k !== "everyone" && (k !== "people" || value.people)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Lab>
            <Lab text="Event" htmlFor={`${id}e`}><EventPick id={`${id}e`} value={value.event} onChange={(v) => set("event", v)} /></Lab>
            <Lab text="Season page section" htmlFor={`${id}p`} hint="Where it goes on the public season pages, if it's approved for them."><select id={`${id}p`} value={value.section ?? ""} onChange={(e) => set("section", e.target.value || null)} className={inputCls}><option value="">Not set</option>{Object.entries(SECTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Lab>
          </div>
          {value.people && <Lab text="Also let in" hint="These people can see it even when the rule above, or its folder, leaves them out."><PeoplePick value={value.people} onChange={(v) => set("people", v)} /></Lab>}
        </>
      )}
    </div>
  );
}

/** What this doc's labels say, in one line for a list. */
export const metaLine = (d: DocRow, site: string | null) => dot(label(TYPES, d.type), site ?? d.owner ?? d.by, seasonLabel(d.season));

// ---------------------------------------------------------------- finding a doc to point at
export function DocFind({ not, onPick, onCancel, find = "Find the newer doc" }: { not?: string; onPick: (d: DocRow) => void; onCancel: () => void; find?: string }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<DocRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    if (q.trim().length < 2) return;
    const t = setTimeout(() => rpc<{ rows: DocRow[] }>("doc_list", { p: { q, limit: 6 } }).then((r) => n === seq.current && setRows(r.rows.filter((d) => d.id !== not)), (e) => setErr(errMsg(e))), 250);
    return () => clearTimeout(t);
  }, [q, not]);
  return (
    <div className="rounded-xl border border-[color:var(--t-line)] p-3">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={find} aria-label={find} className={inputCls} />
      {err && <p className="mt-2 text-sm text-[color:var(--p-error-text)]">{err}</p>}
      {q.trim().length >= 2 && <ul className="mt-2 !list-none !p-0">{rows.map((d) => <li key={d.id}><button type="button" onClick={() => onPick(d)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-[color:var(--p-hint-bg)]"><Badge d={d} /><span className="min-w-0 truncate">{d.title}</span></button></li>)}</ul>}
      <button type="button" onClick={onCancel} className={`${btnGhost} mt-2`}>Cancel</button>
    </div>
  );
}

/** Yes or no, in place. */
export function Sure({ children, yes, busy, onYes, onNo }: { children: ReactNode; yes: string; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return <div role="alertdialog" aria-label={yes} className="rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--t-note)] p-3 text-sm"><div>{children}</div><div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={onYes} className={btnCta}>{yes}</button><button type="button" onClick={onNo} className={btnGhost}>Cancel</button></div></div>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className={`px-4 py-5 text-sm ${muted}`}>{children}</p>;
