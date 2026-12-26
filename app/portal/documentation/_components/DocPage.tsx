"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import useNarrowScreen from "@/components/useNarrowScreen";
import { AUDIENCES, SECTIONS, TYPES, USE_APPS, docHref, lessonHref, driveFrames, label, seasonLabel, type DocFull, type DocRow, type Rich, type Use } from "@/lib/docs";
import { frontMatter, toMarkdown } from "@/lib/docs-markdown";
import { rpc } from "@/lib/inventory-client";
import { getAccess, makeGoogleDoc } from "../actions";
import { approve } from "../website/actions";
import { Badge, CheckMark, DocFind, LabelForm, Star, Sure, dot, labelArgs, type Labels } from "./bits";
import { DocBody, pictureSrc } from "./DocBody";
import { ScanCard } from "./Label";
import { PhotoPanel } from "./PhotoPanel";
import { Page, useDocs, useLoad, useSave } from "./shell";
import { btnCta, btnGhost, btnSmall, card, chip, errorBox, inputCls, lbl, linkBtn, muted, okText, waitText } from "./ui";

const BASE = "/portal/documentation";
const day = (iso: string, withYear = true) => new Date(iso.length === 10 ? `${iso}T12:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) });

export const labelsOf = (d: DocFull): Labels => ({ type: d.type, topics: d.topics, season: d.season, subteam: d.subteam, tags: d.tags, aliases: d.aliases, owner: d.owner_id, check_by: d.check_by, audience: d.audience, event: d.event, section: d.section, day: d.day ?? null, ...(d.can.people ? { people: d.people } : {}) });

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function DocPage({ code }: { code: string }) {
  const { topic, topicPath, reload: reboot } = useDocs();
  const { data: d, err, busy, reload } = useLoad(code, () => rpc<DocFull | null>("doc_get", { p_code: code }));
  if (!d) return <Page title={busy ? undefined : "Not here"}>{err ? <p role="alert" className={errorBox}>{err}</p> : <p className={muted}>{busy ? "Loading…" : <>This doc was removed, or it isn&apos;t shared with you. <Link href={`${BASE}/browse`}>Browse all docs</Link></>}</p>}</Page>;
  const again = async () => { await reload(); reboot(); };
  const first = d.topics[0] ? topic(d.topics[0]) : undefined;
  const crumbs = <nav aria-label="Where this is" className="mb-2.5 text-[13.5px] text-[color:var(--t-muted)] print:hidden"><Link href={`${BASE}/browse`} className="text-[color:var(--t-muted)]! no-underline hover:underline">Browse</Link>{first && [first.parent ? topic(first.parent) : null, first].map((t) => t && <span key={t.id}> › <Link href={`${BASE}/browse?topic=${t.id}`} className="text-[color:var(--t-muted)]! no-underline hover:underline">{t.name}</Link></span>)}</nav>;
  if (d.kind === "media") return <Page><div className="max-w-3xl"><nav className="mb-2.5 text-[13.5px]"><Link href={`${BASE}/media`} className="text-[color:var(--t-muted)]! no-underline hover:underline">‹ Media</Link></nav><div className={`${card} p-4 sm:p-6`}><PhotoPanel d={d} big onChange={again} /></div></div></Page>;
  return (
    <Page>
      {crumbs}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        <article className={`${card} doc-print min-w-0 px-4 py-5 sm:px-8 sm:py-7`}>
          <Top d={d} again={again} />
          {d.replaced_by && <p className="!mb-4 rounded-lg bg-[color:var(--t-note)] px-4 py-3 text-sm">There&apos;s a newer one: <Link href={docHref(d.replaced_by.code)} className="font-semibold">{d.replaced_by.title}</Link></p>}
          {d.kind === "page" && <DocBody doc={d.body ?? { type: "doc" }} />}
          {d.kind === "link" && d.url && <a href={d.url} target="_blank" rel="noopener noreferrer" className={btnCta}>Open {hostOf(d.url)}</a>}
          {d.kind === "drive" && <DriveFile d={d} />}
          {d.lesson && <div className="flex flex-wrap gap-2">
            {d.lesson.file && <a href={`/api/files/${d.lesson.file}`} target="_blank" rel="noopener noreferrer" className={btnCta}>Open the file</a>}
            <Link href={lessonHref(d.lesson.slug)} className={d.lesson.file ? btnGhost : btnCta}>{d.lesson.path ? "Go to the lesson" : "Open the lesson"}</Link>
          </div>}
        </article>
        <Side key={`${d.id}${d.changed}`} d={d} again={again} topicPath={topicPath} />
      </div>
    </Page>
  );
}

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "the link"; } };

function Top({ d, again }: { d: DocFull; again: () => Promise<void> }) {
  return (
    <header className="mb-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <Badge d={d} />{d.type && <span className={chip}>{label(TYPES, d.type)}</span>}<CheckMark d={d} />
        {d.checked && d.checked_by && <span className={`text-[12.5px] ${muted}`}>by {d.checked_by}, {day(d.checked)}</span>}
        <span className="ml-auto flex items-center gap-2 print:hidden">
          {d.can.edit && d.kind === "page" && <Link href={`${docHref(d.code)}/edit`} className={btnGhost}>Edit</Link>}
          {d.kind === "page" && <Export d={d} />}
          <Star d={d} />
        </span>
      </div>
      <h1 className="!mb-1.5 !mt-3 break-words font-display !text-[28px] font-extrabold leading-tight text-[color:var(--t-title)] sm:!text-[34px]">{d.title}</h1>
      {d.summary && <p className={`!mb-3 text-base ${muted}`}>{d.summary}</p>}
      <p className={`!mb-0 text-[12.5px] ${muted}`}>{dot(d.changed && `Changed ${day(d.changed)}${d.by ? ` by ${d.by}` : ""}`, d.folder && `In Drive: ${d.folder}`)}</p>
      <Checks d={d} again={again} />
    </header>
  );
}

/** For people who check docs: is it still right? */
function Checks({ d, again }: { d: DocFull; again: () => Promise<void> }) {
  const [finding, setFinding] = useState(false);
  const { save, busy, mark } = useSave();
  const [seen, setSeen] = useState(d.checked);
  if (!d.can.check && !d.can.edit) return null;
  const late = d.check_by && d.check_by < new Date().toISOString().slice(0, 10), changed = d.checked && Date.parse(d.changed) > Date.parse(d.checked) + 60_000;
  const ask = d.can.check && !d.replaced && (!d.checked || late || changed) && d.kind !== "link";
  return (
    <div className="mt-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        {ask && <button type="button" disabled={busy} className={btnCta} onClick={() => save(async () => { await rpc("doc_check", { p_id: d.id }); await again(); }, "✓ Marked as checked")}>{d.checked ? "Still right" : "Mark as checked"}</button>}
        {d.can.check && d.checked && !late && !changed && seen === d.checked && <button type="button" className={btnSmall} onClick={() => save(async () => { await rpc("doc_check", { p_id: d.id, p_on: false }); await again(); }, "✓ Mark taken off").then(() => setSeen(null))}>Take the check off</button>}
        {d.can.edit && !finding && (d.replaced ? <button type="button" className={btnSmall} onClick={() => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { replaced_by: null } }); await again(); })}>Not replaced after all</button> : (late || ask) && <button type="button" className={btnGhost} onClick={() => setFinding(true)}>Replaced by…</button>)}
        {mark}
      </div>
      {finding && <div className="mt-2 max-w-md"><DocFind not={d.id} onCancel={() => setFinding(false)} onPick={(x: DocRow) => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { replaced_by: x.id } }); setFinding(false); await again(); })} /></div>}
    </div>
  );
}

function Export({ d }: { d: DocFull }) {
  const [open, setOpen] = useState(false), [url, setUrl] = useState<string | null>(null);
  const { can, topicPath } = useDocs();
  const { save, busy, mark } = useSave();
  const md = () => frontMatter({ title: d.title, summary: d.summary, type: label(TYPES, d.type), season: d.season === 0 ? "Every season" : d.season, subteam: d.subteam, topics: d.topics.map((t) => topicPath(t).replace(" › ", " > ")), tags: d.tags, link: window.location.href })
    + `# ${d.title}\n\n${toMarkdown(d.body ?? ({ type: "doc" } as Rich), (a) => (a.video ? window.location.href : typeof (a.file ?? a.media) === "string" ? `${window.location.origin}${pictureSrc(a, {})}` : null))}`;
  const item = (text: string, run: () => void) => <button type="button" role="menuitem" disabled={busy} onClick={run} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-[color:var(--p-hint-bg)]">{text}</button>;
  return (
    <span className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      {open && <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />}
      <button type="button" aria-haspopup="menu" aria-expanded={open} className={btnGhost} onClick={() => setOpen(!open)}>Export</button>
      {open && <div role="menu" className="portal-surface absolute right-0 z-20 mt-1.5 w-60 rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] py-1.5 shadow-xl">
        {item("Print or save as PDF", () => { setOpen(false); setTimeout(() => window.print(), 50); })}
        {item("Download as Markdown", () => { download(`${d.title.replace(/[\\/:*?"<>|]+/g, " ").trim()}.md`, md()); setOpen(false); })}
        {item("Copy as Markdown", () => save(() => navigator.clipboard.writeText(md()), "✓ Copied"))}
        {can("write") && (url ? <a href={url} target="_blank" rel="noopener noreferrer" className="block px-4 py-2.5 text-sm font-semibold">Open the new Google Doc</a> : item(busy ? "Working…" : "Save as a Google Doc", () => save(async () => { const r = await makeGoogleDoc(d.code); if (r.url) setUrl(r.url); return r; }, "✓ Made")))}
        {mark && <div className="px-4 py-1.5">{mark}</div>}
      </div>}
    </span>
  );
}

/** A Drive file, shown by Google inside the page. Google decides whether this person may open or edit it. */
function DriveFile({ d }: { d: DocFull }) {
  const phone = useNarrowScreen("(max-width: 767px)");
  const f = driveFrames(d.drive!, d.mime);
  const [pick, setPick] = useState<"view" | "edit" | "words" | null>(null);
  const show = pick ?? (phone ? (d.has_text ? "words" : "none") : "view");
  const { save, busy, mark } = useSave();
  const tab = (k: "view" | "edit" | "words", t: string) => <button key={k} type="button" aria-pressed={show === k} onClick={() => setPick(k)} className={`${btnSmall} ${show === k ? "bg-[color:var(--p-cta-bg)]! text-[color:var(--p-cta-text)]!" : ""}`}>{t}</button>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <a href={f.open} target="_blank" rel="noopener noreferrer" className={btnCta}>Open in {f.edit ? "Google" : "Drive"}</a>
        {tab("view", "Read here")}{f.edit && tab("edit", "Edit here")}{d.has_text && tab("words", "Just the words")}
      </div>
      {(show === "view" || show === "edit") && <iframe key={show} src={show === "edit" ? f.edit! : f.view} title={d.title} allow="fullscreen; clipboard-write" className="h-[72vh] min-h-[420px] w-full rounded-[10px] border border-[color:var(--t-line)] bg-white" />}
      {show === "words" && <Words id={d.id} />}
      <p className={`!mb-0 mt-2.5 text-[13px] ${muted}`}>{show === "edit" ? "Google saves your changes. If it asks you to sign in and won't let you, use Open in Google. " : "Can't open it? "}
        <button type="button" disabled={busy} className={linkBtn} onClick={() => save(async () => { const r = await getAccess(d.id); if (r.ok) setPick((p) => (p === "view" ? null : p)); return r; }, "✓ You can open it now. Sign in to Google with the email in your profile.")}>{busy ? "Asking Google…" : "Get access"}</button> {mark}</p>
    </div>
  );
}

function Words({ id }: { id: string }) {
  const { data, err } = useLoad(`words:${id}`, () => rpc<string | null>("doc_words_in", { p_id: id }));
  return err ? <p className={errorBox}>{err}</p> : <div className="max-h-[72vh] overflow-y-auto whitespace-pre-wrap break-words rounded-[10px] border border-[color:var(--t-line)] bg-[color:var(--t-note)] p-4 text-[14.5px] leading-relaxed">{data ?? "Loading…"}</div>;
}

/** The labels, and the buttons for people who run things. */
function Side({ d, again, topicPath }: { d: DocFull; again: () => Promise<void>; topicPath: (id: string) => string }) {
  const { can } = useDocs();
  const router = useRouter();
  const [edit, setEdit] = useState(false), [labels, setLabels] = useState(() => labelsOf(d)), [title, setTitle] = useState(d.title), [summary, setSummary] = useState(d.summary ?? ""), [url, setUrl] = useState(d.url ?? "");
  const [sure, setSure] = useState<"delete" | "hide" | null>(null), [past, setPast] = useState(false);
  const { save, busy, mark, clear } = useSave();
  const rows: [string, ReactNode][] = [
    ["Owner", d.owner], ["Topics", d.topics.length > 0 && <span className="flex flex-wrap gap-1">{d.topics.map((t) => <Link key={t} href={`${BASE}/browse?topic=${t}`} className={chip} title={topicPath(t)}>{topicPath(t).split(" › ").pop()}</Link>)}</span>],
    ["Day", d.day && day(d.day)], ["Season", seasonLabel(d.season)], ["Sub-team", d.subteam], ["Tags", d.tags.join(", ")], ["Also called", d.aliases.join(", ")], ["Event", d.event?.title], ["Section", label(SECTIONS, d.section)], ["Check by", d.check_by && new Date(`${d.check_by}T12:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })],
    ["Seen by", label(AUDIENCES, d.audience ?? d.folder_audience ?? "everyone") + (d.people.length ? ` + ${d.people.length}` : "")],
  ];
  const store = () => save(async () => {
    if (d.kind === "link") await rpc("doc_link_save", { p: { id: d.id, url, title, labels: { ...labelArgs(labels), summary } } });
    else await rpc("doc_label", { p_ids: [d.id], p: { ...labelArgs(labels), ...(d.kind === "page" ? {} : { summary, ...(title !== d.title ? { title } : {}) }) } });
    setEdit(false); await again();
  });
  return (
    <aside className="min-w-0 space-y-3.5 print:hidden">
      <div className={`${card} p-4`}>
        {!edit ? (
          <><dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-2 gap-y-2.5 text-[13.5px]">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className={muted}>{k}</dt><dd className="m-0 min-w-0 break-words">{v}</dd></div>)}</dl>
            {(d.can.edit || mark) && <div className="mt-3 flex flex-wrap items-center gap-2">{d.can.edit && <button type="button" className={btnGhost} onClick={() => { setEdit(true); clear(); }}>Edit labels</button>}{mark}</div>}</>
        ) : (
          <div className="space-y-4">
            {d.kind !== "page" && <><div><label htmlFor="s-title" className={`${lbl} mb-1 block`}>Title here</label><input id="s-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={inputCls} />{d.kind === "drive" && <p className={`!mb-0 mt-1 text-xs ${muted}`}>The file keeps its name in Drive.</p>}</div>
              {d.kind === "link" && <div><label htmlFor="s-url" className={`${lbl} mb-1 block`}>Link</label><input id="s-url" value={url} onChange={(e) => setUrl(e.target.value)} className={inputCls} /></div>}
              <div><label htmlFor="s-sum" className={`${lbl} mb-1 block`}>In one sentence</label><input id="s-sum" value={summary} maxLength={300} onChange={(e) => setSummary(e.target.value)} className={inputCls} /></div></>}
            <LabelForm value={labels} onChange={setLabels} inherits={d.folder_audience} start />
            <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy} className={btnCta} onClick={store}>{busy ? "Saving…" : "Save labels"}</button><button type="button" className={btnGhost} onClick={() => { setEdit(false); setLabels(labelsOf(d)); setTitle(d.title); setSummary(d.summary ?? ""); clear(); }}>Cancel</button>{mark}</div>
          </div>
        )}
      </div>
      {!edit && <UsedIn id={d.id} />}
      {!edit && <ScanCard d={d} />}
      {can("organize") && !edit && <Pin d={d} again={again} />}
      {d.can.site && !edit && <Site d={d} again={again} />}
      {d.can.edit && !edit && (
        <div className="flex flex-wrap gap-2">
          {d.kind === "page" && <button type="button" className={btnSmall} onClick={() => setPast(!past)}>{past ? "Hide" : "Older versions"}</button>}
          {d.kind === "drive" ? can("organize") && <button type="button" className={btnSmall} onClick={() => setSure("hide")}>Hide from Documentation</button> : <button type="button" className={btnSmall} onClick={() => setSure("delete")}>Delete</button>}
        </div>
      )}
      {past && <History d={d} />}
      {sure && <Sure yes={sure === "hide" ? "Hide it" : "Delete it"} busy={busy} onNo={() => setSure(null)} onYes={() => save(async () => { if (sure === "hide") await rpc("doc_hide", { p_ids: [d.id], p_on: true }); else await rpc("doc_delete", { p_id: d.id }); router.push(`${BASE}/browse`); await again(); })}>
        {sure === "hide" ? "It stays in Google Drive, but nobody will find it here. A Lead can bring it back under Admin, Folders." : `Nobody will find “${d.title}” here any more. A Lead can bring it back under Admin, Settings.`}</Sure>}
    </aside>
  );
}

/** The tasks, training, parts and events this doc is attached to. It's attached from over there. */
function UsedIn({ id }: { id: string }) {
  const { data } = useLoad(`used:${id}`, () => rpc<Use[]>("doc_used_in", { p_id: id }));
  if (!data?.length) return null;
  return <div className={`${card} p-4 text-[13.5px]`}><div className={`${lbl} mb-1.5`}>Used in</div><ul className="!m-0 !list-none space-y-1.5 !p-0">{data.map((u) => <li key={u.app + u.key} className="break-words">{USE_APPS[u.app].name}: <Link href={USE_APPS[u.app].href(u.key)}>{u.title}</Link></li>)}</ul></div>;
}

function Pin({ d, again }: { d: DocFull; again: () => Promise<void> }) {
  const { save, busy, mark } = useSave();
  return <div className="flex items-center gap-2"><button type="button" disabled={busy} className={btnSmall} onClick={() => save(async () => { await rpc("doc_label", { p_ids: [d.id], p: { pinned: !d.pinned } }); await again(); })}>{d.pinned ? "Take off Home" : "Pin on Home"}</button>{mark}</div>;
}

/** The second approval, only for the public site. */
export function Site({ d, again }: { d: DocFull; again: () => Promise<void> }) {
  const { save, busy, mark } = useSave();
  const [asked, setAsked] = useState(false);
  const { data: s, reload } = useLoad(`site:${d.id}:${d.version}:${d.site}`, () => rpc<{ newer: boolean; year: number | null; live: boolean; pics: boolean; error: string | null } | null>("site_state", { p_id: d.id }));
  const [note, setNote] = useState<string | null>(null);
  const set = (on: boolean) => save(async () => { const r = await approve([d.id], on, !!s?.pics); if (r.error) throw new Error(r.error); setNote(r.note ?? null); setAsked(false); await Promise.all([again(), reload()]); });
  const where = !s ? null : !s.year ? <>It has no season, so no page shows it yet. Set one under Edit labels.</> : s.live ? <>On the <Link href={`/seasons/${s.year}`}>{s.year} page</Link>.</> : <>It shows once the {s.year} page is published.</>;
  return (
    <div className={`${card} p-4 text-[13.5px]`}>
      <div className={`${lbl} mb-1.5`}>Public website</div>
      {d.site && !asked ? <><p className={`!mb-2 font-semibold ${okText}`}>✓ Approved{d.site_by ? ` by ${d.site_by}` : ""}{d.site_at ? `, ${day(d.site_at)}` : ""}</p>{where && <p className="!mb-2">{where}</p>}{s?.newer && <p className={`!mb-2 font-semibold ${waitText}`}>Changed since. Visitors still see the version that was approved.</p>}<div className="flex flex-wrap gap-2">{s?.newer && <button type="button" disabled={busy} className={btnCta} onClick={() => setAsked(true)}>Approve the changes</button>}<button type="button" disabled={busy} className={btnSmall} onClick={() => set(false)}>Take it back</button></div></>
        : d.site_blocked ? <p className={`!mb-0 ${muted}`}>Not everyone on the team can see this, so it can&apos;t go on the website.</p>
        : asked ? <Sure yes={s?.pics ? "Yes, everyone has a release" : "Approve"} busy={busy} onNo={() => setAsked(false)} onYes={() => set(true)}>{d.kind === "media" ? "Does everyone shown have a media release? Anyone will be able to see this." : <>Anyone will be able to read this. Check it for members&apos; names and private details.{s?.pics && " It has photos or videos, so check too that everyone shown has a media release. Ones picked from Media are approved along with it."}</>}</Sure>
        : <><p className={`!mb-2 ${muted}`}>Not on the public season pages.</p><button type="button" disabled={!s} className={btnGhost} onClick={() => setAsked(true)}>Show on website</button></>}
      {d.kind === "page" && <p className="!mb-0 mt-2.5"><a href={`/seasons/preview?page=${d.code}`} target="_blank" rel="noopener">Preview how visitors see it</a></p>}
      {(note ?? s?.error) && <p className={`!mb-0 mt-2 ${waitText}`}>{note ?? s?.error}</p>}
      {mark && <div className="mt-2">{mark}</div>}
    </div>
  );
}

function History({ d }: { d: DocFull }) {
  const { data, err, reload } = useLoad(`past:${d.id}:${d.version}`, () => rpc<{ n: number; at: string; by: string | null }[]>("doc_history", { p_id: d.id }));
  const [open, setOpen] = useState<{ n: number; body: Rich } | null>(null);
  const { save, busy, mark } = useSave();
  const router = useRouter();
  return (
    <div className={`${card} p-4 text-[13.5px]`}>
      <div className={`${lbl} mb-2`}>Older versions</div>
      {err && <p className={errorBox}>{err}</p>}
      <ul className="!m-0 max-h-64 !list-none space-y-1 overflow-y-auto !p-0">{data?.map((v) => <li key={v.n}><button type="button" className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-[color:var(--p-hint-bg)]" onClick={() => save(async () => setOpen({ n: v.n, body: await rpc<Rich>("doc_version", { p_id: d.id, p_n: v.n }) }), "")}>{new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{v.by && ` · ${v.by}`}{v.n === d.version && " · now"}</button></li>)}</ul>
      {open && <div className="mt-3 border-t border-[color:var(--t-line)] pt-3"><div className="max-h-96 overflow-y-auto"><DocBody doc={open.body} /></div>
        {open.n !== d.version && <button type="button" disabled={busy} className={`${btnCta} mt-3`} onClick={() => save(async () => { await rpc("doc_page_save", { p: { id: d.id, base: d.version, title: d.title, summary: d.summary, body: open.body } }); await reload(); router.refresh(); window.location.reload(); }, "✓ Put back")}>Put this version back</button>}</div>}
      {mark}
    </div>
  );
}
