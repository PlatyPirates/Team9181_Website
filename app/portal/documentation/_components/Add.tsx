"use client";
// Add a doc: write a page, paste a link, or bring in a Markdown file.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { docHref, seasonNow, today } from "@/lib/docs";
import { fromMarkdown } from "@/lib/docs-markdown";
import { rpc } from "@/lib/inventory-client";
import { LabelForm, blankLabels, labelArgs } from "./bits";
import { PageEditor, type Start } from "./PageEditor";
import { USE_KEY } from "./PhotoPanel";
import { Page, useDocs, useSave } from "./shell";
import { btnCta, card, inputCls, lbl, muted } from "./ui";

export function Add({ topic, notebook, log, want }: { /** Goes straight to a Captain's Log entry for this season. */ log?: number; topic?: string; /** Goes straight to a notebook entry. */ notebook?: boolean; /** Goes straight to a page that answers something on the Wanted list. */ want?: { id: string; title: string } }) {
  const { boot, can, reload } = useDocs();
  const router = useRouter();
  const [start, setStart] = useState<Start | null>(null), [tab, setTab] = useState<"link" | null>(null);
  const [url, setUrl] = useState(""), [title, setTitle] = useState(""), [note, setNote] = useState("");
  const [labels, setLabels] = useState(() => ({ ...blankLabels(boot.me), topics: topic ? [topic] : [] }));
  const { save, busy, mark, clear } = useSave();
  // "Use in a page" on a photo leads here.
  useEffect(() => {
    const raw = sessionStorage.getItem(USE_KEY);
    if (!raw) return;
    sessionStorage.removeItem(USE_KEY);
    try {
      const p = JSON.parse(raw) as { id: string; title: string; video?: boolean };
      Promise.resolve().then(() => setStart({ id: crypto.randomUUID(), base: 0, title: "", summary: "", labels, body: { type: "doc", content: [{ type: "picture", attrs: { media: p.id, video: !!p.video, alt: p.title } }, { type: "paragraph" }] } }));
    } catch { /* not ours */ }
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps -- once, when the page opens
  const blank = (p: Partial<Start> = {}): Start => ({ id: crypto.randomUUID(), base: 0, title: "", summary: "", body: { type: "doc", content: [{ type: "paragraph" }] }, labels, ...p });
  const entry = () => blank({ labels: { ...labels, type: "notebook", day: today(), season: seasonNow(), subteam: boot.subteams?.[0] ?? null } });
  const logged = () => blank({ labels: { ...labels, type: "log", day: log === seasonNow() ? today() : null, season: log!, subteam: boot.subteams?.[0] ?? null } });
  if (!start && can("write") && (notebook || want || log)) setStart(notebook ? entry() : log ? logged() : blank({ title: want!.title, want: want!.id }));
  if (start) return <PageEditor start={start} />;
  const write = (p: Partial<Start> = {}) => setStart(blank(p));
  const read = (f: File) => save(async () => {
    if (f.size > 400_000) throw new Error("That file is too long for one page.");
    const m = fromMarkdown(await f.text());
    write({ title: m.title ?? f.name.replace(/\.\w+$/, ""), summary: m.summary ?? "", body: m.doc, notice: `Brought in from ${f.name}. Look it over, then save.${m.pics ? ` It pointed to ${m.pics} ${m.pics === 1 ? "picture" : "pictures"} that can't come along, so add ${m.pics === 1 ? "it" : "them"} again where it says [Picture].` : ""}` });
  }, "");
  const way = (name: string, about: string, color: string, icon: ReactNode, to: (() => void) | string) => {
    const cls = `${card} flex w-full items-center gap-4 p-4 text-left no-underline hover:bg-[color:var(--p-hint-bg)]`;
    const inside = <><span className="grid size-12 shrink-0 place-items-center rounded-xl text-white" style={{ background: color }}><svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{icon}</svg></span>
      <span className="min-w-0"><b className="block text-base text-[color:var(--p-text)]">{name}</b><span className={`block text-sm ${muted}`}>{about}</span></span></>;
    return typeof to === "string" ? <Link href={to} className={cls}>{inside}</Link> : <button type="button" onClick={to} className={cls}>{inside}</button>;
  };
  if (tab === "link") {
    return (
      <Page title="Paste a link" over={<button type="button" onClick={() => { setTab(null); clear(); }} className="hover:underline">‹ Add a doc</button>} need="write">
        <form className={`${card} max-w-2xl space-y-4 p-4`} onSubmit={async (e) => {
          e.preventDefault();
          const code = await save(async () => { if (!labels.topics.length) throw new Error("Pick at least one topic, so people can find it."); return rpc<string>("doc_link_save", { p: { url: /^https?:/i.test(url.trim()) ? url : `https://${url.trim()}`, title, labels: { ...labelArgs(labels), summary: note } } }); });
          if (code) { reload(); router.push(docHref(code)); }
        }}>
          <div><label htmlFor="add-url" className={`${lbl} mb-1 block`}>Link</label><input id="add-url" inputMode="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.wpilib.org/…" className={inputCls} /></div>
          <div><label htmlFor="add-title" className={`${lbl} mb-1 block`}>Title</label><input id="add-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What people would call it" className={inputCls} /></div>
          <div><label htmlFor="add-note" className={`${lbl} mb-1 block`}>What it&apos;s good for</label><input id="add-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></div>
          <LabelForm value={labels} onChange={setLabels} />
          <div className="flex flex-wrap items-center gap-3"><button disabled={busy} className={btnCta}>{busy ? "Saving…" : "Add it"}</button>{mark}</div>
        </form>
      </Page>
    );
  }
  return (
    <Page title="Add a doc" need="write">
      <div className="max-w-2xl space-y-3">
        {way("Write a page", "A short how-to or decision, right in the portal", "#6b1e2a", <path d="m5 19 1-4L16.5 4.5l3 3L9 18z" />, () => write())}
        {way("Notebook entry", "What you worked on, with photos", "#0f766e", <path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />, () => setStart(entry()))}
        {way("Paste a link", "A website, an Onshape drawing, a video", "#475569", <path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5" />, () => setTab("link"))}
        {way("Photos or video", "They go to the team's Google Drive", "#be185d", <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 18 6-5 4 3 3-2.5 4 4" /></>, "/portal/documentation/media?add=1")}
        <label className={`${card} flex cursor-pointer items-center gap-4 p-4 hover:bg-[color:var(--p-hint-bg)]`}>
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#1d4ed8] font-mono text-sm font-bold text-white">.md</span>
          <span className="min-w-0"><b className="block text-base">Markdown file</b><span className={`block text-sm ${muted}`}>Bring in a .md file, such as a page&apos;s copy in Google Drive</span></span>
          <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) read(f); }} />
        </label>
        {mark}
        <p className={`text-sm ${muted}`}>Files in Google Drive don&apos;t need adding. They show up by themselves when they&apos;re in a folder a Lead turned on.</p>
      </div>
    </Page>
  );
}
