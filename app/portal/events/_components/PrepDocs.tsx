"use client";
// Event page: prep docs (brainstorm, research, timeline, budget, media...) kept
// with the event in its Drive folder, each with its own "who can see it".
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AUDIENCE_LABEL, DOC_ICON, type DocAudience, type DocStage, type EvtDoc, type LibraryDoc } from "@/lib/events";
import { createPrepDoc, linkPrepDoc, prepLibrary, removePrepDoc, resyncPrepDoc, reusePrepDoc, updatePrepDoc, type DocAccess } from "../prep-actions";
import type { ActionState } from "../actions";
import { Field, btnCta, btnGhost, btnSmall, inputCls, muted, panel } from "./ui";

export interface TemplateInfo { key: string; label: string; kind: EvtDoc["kind"]; about: string }
type Member = { id: string; name: string; role: string };

const warnText = "text-[color:var(--p-error-text)]";
const blank: DocAccess = { audience: "team", include_parents: false, others_edit: true, people: [] };

function Msg({ m }: { m: ActionState | null }) {
  if (!m || (!m.error && !m.message)) return null;
  return <p role="status" className={`text-xs ${m.error ? warnText : muted}`}>{m.error ?? m.message}</p>;
}

function useRun() {
  const [msg, setMsg] = useState<ActionState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (f: () => Promise<ActionState>, after?: (r: ActionState) => void) => start(async () => {
    const r = await f();
    setMsg(r);
    after?.(r);
    router.refresh();
  });
  return { msg, setMsg, pending, run };
}

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

function audienceText(d: Pick<EvtDoc, "audience" | "include_parents">, count?: number) {
  if (d.audience === "mentors") return d.include_parents ? "Mentors and parents" : "Mentors";
  if (d.audience === "select") return `${count ?? 0} ${count === 1 ? "person" : "people"} picked`;
  return AUDIENCE_LABEL[d.audience];
}

/** Who can see it: the five choices, plus parents / people / edit options. */
export function AccessFields({ value: a, onChange, members }: { value: DocAccess; onChange: (a: DocAccess) => void; members: Member[] }) {
  const [add, setAdd] = useState("");
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? "Someone";
  return (
    <div className="space-y-2">
      <Field label="Who can see it">
        <select className={inputCls} value={a.audience} onChange={(e) => onChange({ ...a, audience: e.target.value as DocAudience })}>
          {(Object.keys(AUDIENCE_LABEL) as DocAudience[]).map((k) => <option key={k} value={k}>{AUDIENCE_LABEL[k]}</option>)}
        </select>
      </Field>
      {a.audience === "mentors" && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={a.include_parents} onChange={(e) => onChange({ ...a, include_parents: e.target.checked })} /> Include parents
        </label>
      )}
      {a.audience === "select" && (
        <div className="space-y-2">
          <ul className="flex flex-wrap gap-2">
            {a.people.map((id) => (
              <li key={id} className="inline-flex items-center gap-1 rounded-full border border-[color:var(--p-border)] px-3 py-1 text-sm">
                {nameOf(id)}
                <button type="button" aria-label={`Remove ${nameOf(id)}`} className="ml-1 text-[color:var(--p-text-muted)]"
                  onClick={() => onChange({ ...a, people: a.people.filter((x) => x !== id) })}>×</button>
              </li>
            ))}
            {!a.people.length && <li className={`text-sm ${muted}`}>Nobody picked yet.</li>}
          </ul>
          <div className="flex flex-col gap-2 sm:flex-row">
            <select className={inputCls} value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Add a person">
              <option value="">Add someone…</option>
              {members.filter((m) => !a.people.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.role})</option>)}
            </select>
            <button type="button" className={btnGhost} disabled={!add} onClick={() => { onChange({ ...a, people: [...a.people, add] }); setAdd(""); }}>Add</button>
          </div>
        </div>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={a.others_edit} onChange={(e) => onChange({ ...a, others_edit: e.target.checked })} className="mt-1" />
        <span>They can edit it too <span className={muted}>(otherwise view only; organizers can always edit)</span></span>
      </label>
      <p className={`text-xs ${muted}`}>Organizers and Leads always see every doc. The Drive file is shared with exactly these people.</p>
    </div>
  );
}

const COPY: Record<DocStage, { id: string; title: string; about: string; empty: string; hint: string }> = {
  prep: {
    id: "prep", title: "Prep docs", empty: "No prep docs yet.", hint: "add prep docs",
    about: "Brainstorms, research, timelines and files for putting this event together. They stay with the event, so next year's organizers can reuse them.",
  },
  after: {
    id: "writeups", title: "Write-ups and files", empty: "Nothing here yet.", hint: "add write-ups",
    about: "What came out of the event: a write-up, news coverage, a highlight video, thank-you letters, lessons for next time.",
  },
};

export function PrepDocs({ eventId, docs: all, docPeople, manages, driveReady, members, templates, stage = "prep" }: {
  stage?: DocStage; eventId: string; docs: EvtDoc[]; docPeople: Record<string, string[]>; manages: boolean; driveReady: boolean; members: Member[]; templates: TemplateInfo[];
}) {
  const [mode, setMode] = useState<null | { kind: "new"; t: TemplateInfo } | { kind: "link" } | { kind: "past" }>(null);
  const docs = all.filter((d) => (d.stage ?? "prep") === stage);
  const copy = COPY[stage];
  if (!docs.length && !manages) return null;
  return (
    <section id={copy.id} className={`${panel} scroll-mt-20 space-y-3`}>
      <div>
        <h2 className="font-display text-lg font-bold text-[color:var(--p-text)]">{copy.title}</h2>
        <p className={`text-sm ${muted}`}>{copy.about}</p>
      </div>
      {docs.length > 0 ? (
        <ul className="divide-y divide-[color:var(--p-border)]">
          {docs.map((d) => <DocRow key={d.id} d={d} eventId={eventId} manages={manages} members={members} people={docPeople[d.id] ?? []} />)}
        </ul>
      ) : <p className={`text-sm ${muted}`}>{copy.empty}</p>}
      {manages && !driveReady && <p className={`text-sm ${muted}`}>A Lead needs to connect Google Drive (Team Events → Settings) before you can {copy.hint}.</p>}
      {manages && driveReady && (mode == null ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">+ New:</span>
            {templates.map((t) => <button key={t.key} type="button" className={btnSmall} title={t.about} onClick={() => setMode({ kind: "new", t })}>{DOC_ICON[t.kind]} {t.label}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSmall} onClick={() => setMode({ kind: "link" })}>🔗 {stage === "after" ? "Link a story, video or file" : "Link a file you have"}</button>
            {stage === "prep" && <button type="button" className={btnSmall} onClick={() => setMode({ kind: "past" })}>🗂️ Reuse from past events</button>}
          </div>
        </div>
      ) : mode.kind === "new" ? (
        <NewForm eventId={eventId} t={mode.t} stage={stage} members={members} onDone={() => setMode(null)} />
      ) : mode.kind === "link" ? (
        <LinkForm eventId={eventId} stage={stage} members={members} onDone={() => setMode(null)} />
      ) : (
        <Library eventId={eventId} members={members} onDone={() => setMode(null)} />
      ))}
    </section>
  );
}

function DocRow({ d, eventId, manages, members, people }: { d: EvtDoc; eventId: string; manages: boolean; members: Member[]; people: string[] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);
  const [about, setAbout] = useState(d.about ?? "");
  const [a, setA] = useState<DocAccess>({ audience: d.audience, include_parents: d.include_parents, others_edit: d.others_edit, people });
  const { msg, pending, run } = useRun();
  const made = !!d.template || !!d.copied_from;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span aria-hidden className="text-lg leading-6">{DOC_ICON[d.kind]}</span>
        <div className="min-w-0 flex-1">
          <a href={d.url} target="_blank" rel="noreferrer" className="break-words font-semibold underline">{d.name}</a>
          {d.about && <div className={`text-xs ${muted}`}>{d.about}</div>}
          <div className={`text-xs ${muted}`}>
            👁 {audienceText(d, people.length)}{d.others_edit ? " · can edit" : " · view only"}
            {manages && d.drive_file_id && d.needs_sync ? " · Drive sharing updates soon" : ""}
            {!d.drive_file_id && d.kind === "link" ? " · outside link (sharing is up to its owner)" : ""}
          </div>
          {manages && d.share_errors?.length > 0 && (
            <div className={`mt-1 text-xs ${warnText}`}>
              Couldn&apos;t share in Drive with {d.share_errors.map((e) => `${e.name ?? e.email} (${e.error})`).join("; ")}.{" "}
              <button type="button" className="underline" disabled={pending} onClick={() => run(() => resyncPrepDoc(eventId, d.id))}>Try again</button>
            </div>
          )}
        </div>
        {manages && !editing && (
          <div className="flex gap-2">
            <button type="button" className={btnSmall} onClick={() => setEditing(true)}>Edit</button>
            <button type="button" className={btnSmall} disabled={pending} onClick={() => {
              const trash = made && window.confirm(`Also move "${d.name}" to the Drive trash?\n\nOK = remove it and trash the file. Cancel = just take it off this event.`);
              if (!trash && !window.confirm(`Take "${d.name}" off this event? The file stays in Drive.`)) return;
              run(() => removePrepDoc(eventId, d.id, trash));
            }}>Remove</button>
          </div>
        )}
      </div>
      {editing && (
        <div className="mt-2 space-y-2 rounded-lg border border-[color:var(--p-border)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputCls} /></Field>
            <Field label="What it's for (optional)"><input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} className={inputCls} /></Field>
          </div>
          <AccessFields value={a} onChange={setA} members={members} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnCta} disabled={pending} onClick={() => run(() => updatePrepDoc(eventId, d.id, name, about, a), (r) => { if (r.ok) setEditing(false); })}>{pending ? "Saving…" : "Save"}</button>
            <button type="button" className={btnGhost} onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      )}
      <Msg m={msg} />
    </li>
  );
}

function NewForm({ eventId, t, stage, members, onDone }: { eventId: string; stage: DocStage; t: TemplateInfo; members: Member[]; onDone: () => void }) {
  const [name, setName] = useState("");
  const [a, setA] = useState<DocAccess>(blank);
  const { msg, pending, run } = useRun();
  return (
    <div className="space-y-3 rounded-lg border border-[color:var(--p-border)] p-3">
      <h3 className="font-display text-base font-bold text-[color:var(--p-text)]">{DOC_ICON[t.kind]} New {t.label}</h3>
      {t.about && <p className={`text-sm ${muted}`}>{t.about}</p>}
      <Field label="Name (optional)"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputCls} placeholder={`${t.label} – event name`} /></Field>
      <AccessFields value={a} onChange={setA} members={members} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnCta} disabled={pending} onClick={() => run(() => createPrepDoc(eventId, t.key, name, a, stage), (r) => { if (r.ok) onDone(); })}>{pending ? "Making it in Drive…" : `Make the ${t.label}`}</button>
        <button type="button" className={btnGhost} onClick={onDone}>Cancel</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}

function LinkForm({ eventId, stage, members, onDone }: { eventId: string; stage: DocStage; members: Member[]; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [a, setA] = useState<DocAccess>(blank);
  const { msg, pending, run } = useRun();
  return (
    <div className="space-y-3 rounded-lg border border-[color:var(--p-border)] p-3">
      <h3 className="font-display text-base font-bold text-[color:var(--p-text)]">🔗 {stage === "after" ? "Link a story, video or file" : "Link a file you have"}</h3>
      <Field label="Link" hint="A Google Doc, Sheet, Slides, Drive file or folder, or any https link (news story, YouTube, Canva…)">
        <input value={url} onChange={(e) => setUrl(e.target.value)} className={inputCls} placeholder="https://docs.google.com/…" inputMode="url" />
      </Field>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Field label="Name" hint="Drive files keep their own name if you leave this empty"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputCls} /></Field>
        <Field label="What it's for (optional)"><input value={about} onChange={(e) => setAbout(e.target.value)} maxLength={500} className={inputCls} /></Field>
      </div>
      <AccessFields value={a} onChange={setA} members={members} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnCta} disabled={pending || !url.trim()} onClick={() => run(() => linkPrepDoc(eventId, url, name, about, a, stage), (r) => { if (r.ok) onDone(); })}>{pending ? "Adding…" : "Add it"}</button>
        <button type="button" className={btnGhost} onClick={onDone}>Cancel</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}

function Library({ eventId, members, onDone }: { eventId: string; members: Member[]; onDone: () => void }) {
  const [search, setSearch] = useState("");
  const [docs, setDocs] = useState<LibraryDoc[] | null>(null);
  const [a, setA] = useState<DocAccess>(blank);
  const [loading, startLoad] = useTransition();
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const { msg, pending, run } = useRun();
  const load = (q: string) => startLoad(async () => {
    const r = await prepLibrary(eventId, q);
    setDocs(r.docs);
    setLoadErr(r.error ?? null);
  });
  useEffect(() => {
    startLoad(async () => {
      const r = await prepLibrary(eventId, "");
      setDocs(r.docs);
      setLoadErr(r.error ?? null);
    });
  }, [eventId]);
  const groups = new Map<string, LibraryDoc[]>();
  for (const d of docs ?? []) (groups.get(d.event_id) ?? groups.set(d.event_id, []).get(d.event_id)!).push(d);
  return (
    <div className="space-y-3 rounded-lg border border-[color:var(--p-border)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-base font-bold text-[color:var(--p-text)]">🗂️ Prep docs from past events</h3>
        <button type="button" className={btnGhost} onClick={onDone}>Close</button>
      </div>
      <p className={`text-sm ${muted}`}>Events of the same type come first. <b>Copy</b> makes a fresh copy in this event&apos;s Prep folder, so last year&apos;s file stays as it was.</p>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); load(search); }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} className={inputCls} placeholder="Search event or doc names" aria-label="Search past prep docs" />
        <button type="submit" className={btnGhost} disabled={loading}>{loading ? "Searching…" : "Search"}</button>
      </form>
      <details className="rounded-lg border border-[color:var(--p-border)] p-2">
        <summary className="cursor-pointer text-sm font-semibold">Who can see the copies: {audienceText(a, a.people.length)}</summary>
        <div className="mt-2"><AccessFields value={a} onChange={setA} members={members} /></div>
      </details>
      {loadErr && <p className={`text-sm ${warnText}`}>{loadErr}</p>}
      {docs && !docs.length && <p className={`text-sm ${muted}`}>No past prep docs found{search ? " for that search" : ""}.</p>}
      <div className="space-y-3">
        {[...groups.values()].map((g) => (
          <div key={g[0]!.event_id}>
            <div className="text-sm font-semibold">{g[0]!.event_title} <span className={`font-normal ${muted}`}>· {dayLabel(g[0]!.event_starts)}{g[0]!.same_type ? "" : " · other type"}</span></div>
            <ul className="mt-1 space-y-1">
              {g.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span aria-hidden>{DOC_ICON[d.kind]}</span>
                  <a href={d.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-words underline">{d.name}</a>
                  <button type="button" className={btnSmall} disabled={pending} onClick={() => run(() => reusePrepDoc(eventId, d.id, a))}>
                    {d.drive_file_id ? "Copy" : "Add link"}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Msg m={msg} />
    </div>
  );
}
