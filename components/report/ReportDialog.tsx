"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { MAX_SHOTS, REPORT_KINDS, REPORT_PRIORITIES, SHOT_KB, SHOT_LIMIT, reportState, type MyReport } from "@/lib/reports";
import { taskHref, tsk } from "@/lib/tasks";
import { hasFiles, useFileDrag } from "@/lib/use-file-drag";
import { createClient } from "@/utils/supabase/client";
import type { ReportApp } from "./ReportButton";

const input = "w-full min-w-0 rounded-lg border border-[color:var(--p-border-strong)] bg-[color:var(--p-input-bg)] px-3 py-2 text-base text-[color:var(--p-text)] sm:text-sm";
const label = "mb-1 block text-sm font-semibold text-[color:var(--p-text)]";
const muted = "text-[color:var(--p-text-muted)]";
const small = "cursor-pointer rounded-lg border border-[color:var(--p-border-strong)] px-3 py-1.5 text-sm font-semibold text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] has-focus-visible:outline-3 has-focus-visible:outline-[#c9a24b]";
const cta = "cursor-pointer rounded-lg bg-[color:var(--p-cta-bg)] px-5 py-2.5 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-60";

interface Shot { file: File; url: string }

/** A row of choices where one is always picked. */
function Pick<K extends string>({ name, legend, items, value, onPick }: { name: string; legend: string; items: readonly { key: K; label: string }[]; value: K; onPick: (k: K) => void }) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className={label}>{legend}</legend>
      <div className="flex gap-1.5">
        {items.map((i) => (
          <label key={i.key} className={`flex-1 cursor-pointer rounded-lg border px-2 py-2 text-center text-sm font-semibold has-focus-visible:outline-3 has-focus-visible:outline-[#c9a24b] ${
            i.key === value ? "border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] text-[color:var(--p-cta-text)]" : "border-[color:var(--p-border-strong)] text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)]"}`}>
            <input type="radio" name={name} value={i.key} checked={i.key === value} onChange={() => onPick(i.key)} className="sr-only" />{i.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function ReportDialog({ open, onClose, signedIn, apps }: { open: boolean; onClose: () => void; signedIn: boolean; apps?: ReportApp[] }) {
  const box = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const [view, setView] = useState<"new" | "mine">("new");
  const [kind, setKind] = useState<(typeof REPORT_KINDS)[number]["key"]>("problem");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState<(typeof REPORT_PRIORITIES)[number]["key"]>("normal");
  const [picked, setPicked] = useState<string | null>(null); // null: the app this page belongs to
  const [contact, setContact] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ lost: number } | null>(null);
  const drag = useFileDrag() && open && view === "new" && !sent && !busy;

  useEffect(() => {
    const d = box.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  const here = apps?.find((a) => path === a.href || path.startsWith(`${a.href}/`))?.key ?? "";
  const app = picked ?? here;

  const add = async (files: File[]) => {
    const pics = files.filter((f) => f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name));
    const room = MAX_SHOTS - shots.length;
    let bad = files.length - pics.length;
    setNote(null);
    const made: Shot[] = [];
    for (const f of pics.slice(0, room)) {
      const s = await shrinkPhoto(f, SHOT_KB);
      if (s.type !== "image/jpeg" || s.size > SHOT_LIMIT) { bad++; continue; }
      made.push({ file: s, url: URL.createObjectURL(s) });
    }
    setShots((old) => [...old, ...made].slice(0, MAX_SHOTS));
    if (pics.length > room) setNote(`Up to ${MAX_SHOTS} pictures fit in one report.`);
    else if (bad) setNote("Only pictures can be added, and this browser couldn't open one of those. A PNG or JPG works.");
  };
  const drop = (s: Shot) => { URL.revokeObjectURL(s.url); setShots((l) => l.filter((x) => x !== s)); setNote(null); };

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData();
    const all = { kind, title, body, priority, app, contact, path: window.location.pathname + window.location.search, screen: `${window.innerWidth} x ${window.innerHeight}`, signed_in: signedIn ? "1" : "",
      website: (e.currentTarget.elements.namedItem("website") as HTMLInputElement).value };
    for (const [k, v] of Object.entries(all)) fd.set(k, v);
    for (const s of shots) fd.append("shot", s.file);
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/report", { method: "POST", body: fd });
      const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; lost?: number };
      if (!r.ok) throw new Error(r.error ?? "Couldn't send it. Try again in a minute.");
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      setTitle(""); setBody(""); setShots([]); setPriority("normal"); setPicked(null); setNote(null);
      setSent({ lost: r.lost ?? 0 });
    } catch (x) {
      setError(x instanceof TypeError ? "No connection. What you typed is still here, so try again when you're back online." : (x as Error).message);
    }
    setBusy(false);
  };

  const close = () => { setSent(null); setError(null); onClose(); };

  return (
    <dialog ref={box} aria-labelledby="report-title" onClose={close}
      onClick={(e) => { if (e.target === box.current) box.current?.close(); }}
      onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length && view === "new" && !sent && !busy) { e.preventDefault(); void add(f); } }}
      onDragOver={(e) => { if (!drag || !hasFiles(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
      onDrop={(e) => { if (!hasFiles(e.dataTransfer)) return; e.preventDefault(); if (!busy && view === "new" && !sent) void add([...e.dataTransfer.files]); }}
      className="portal-surface m-auto max-h-[min(92dvh,820px)] w-[calc(100vw-1.5rem)] max-w-[520px] overflow-y-auto overscroll-contain rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-0 text-left font-body text-base text-[color:var(--p-text)] shadow-2xl backdrop:bg-black/50">
      <div className="p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="report-title" className="!m-0 font-display text-2xl font-extrabold !text-[color:var(--p-text)]">{view === "mine" ? "My reports" : "Report a problem"}</h2>
          <button type="button" onClick={() => box.current?.close()} aria-label="Close" className="-mr-1 -mt-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-2xl leading-none hover:bg-[color:var(--p-hint-bg)]">×</button>
        </div>
        {signedIn && (
          <div className="mb-4 flex gap-4 border-b border-[color:var(--p-border)] text-sm font-semibold">
            {(["new", "mine"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); setSent(null); }}
                className={`-mb-px cursor-pointer border-b-2 pb-2 ${view === v ? "border-[color:var(--p-accent)] text-[color:var(--p-accent)]" : `border-transparent ${muted}`}`}>{v === "new" ? "New report" : "My reports"}</button>
            ))}
          </div>
        )}

        {view === "mine" ? <Mine /> : sent ? (
          <div role="status" className="grid justify-items-start gap-3">
            <p className="!m-0"><b>Sent. Thank you!</b> {signedIn ? "You can see how it's going under My reports." : "The team will take a look."}</p>
            {sent.lost > 0 && <p className="!m-0 text-sm text-[color:var(--p-error-text)]">The words got through, but {sent.lost === 1 ? "a picture" : `${sent.lost} pictures`} didn&apos;t.</p>}
            <div className="flex flex-wrap gap-2"><button type="button" className={cta} onClick={() => box.current?.close()}>Done</button><button type="button" className={small} onClick={() => setSent(null)}>Report something else</button></div>
          </div>
        ) : (
          <form onSubmit={send} className="grid grid-cols-1 gap-4">
            <Pick name="report-kind" legend="What is it?" items={REPORT_KINDS} value={kind} onPick={setKind} />
            <label className="block"><span className={label}>{kind === "problem" ? "What went wrong?" : "What would you like?"}</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} autoComplete="off" className={input}
                placeholder={kind === "problem" ? "e.g. The Save button does nothing" : "e.g. Show birthdays on the calendar"} /></label>
            <label className="block"><span className={label}>Details <span className={`font-normal ${muted}`}>(optional)</span></span>
              <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} className={input}
                placeholder={kind === "problem" ? "What were you doing, and what did you expect?" : "What would it help you do?"} /></label>
            <div>
              <Pick name="report-priority" legend="How important is it?" items={REPORT_PRIORITIES} value={priority} onPick={setPriority} />
              <p className={`!mb-0 mt-1 text-xs ${muted}`}>{REPORT_PRIORITIES.find((p) => p.key === priority)!.hint}</p>
            </div>
            {!!apps?.length && (
              <label className="block"><span className={label}>Which app?</span>
                <select value={app} onChange={(e) => setPicked(e.target.value)} className={input}>
                  <option value="">Not one app, or not sure</option>
                  {apps.map((a) => <option key={a.key} value={a.key}>{a.title}</option>)}
                </select></label>
            )}
            <div className={`rounded-lg border border-dashed border-[color:var(--p-border-strong)] p-3 ${drag ? "bg-[color:var(--p-hint-bg)] outline-2 outline-offset-2 outline-dashed outline-[color:var(--p-accent)]" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 flex-[1_1_12rem] text-sm"><b className="block">Screenshots <span className={`font-normal ${muted}`}>(optional)</span></b>
                  <span className={muted}>{drag ? "Drop them here." : <><span className="pointer-coarse:hidden">Drag them here, paste, or add a file. </span>Up to {MAX_SHOTS}.</>}</span></span>
                {shots.length < MAX_SHOTS && <label className={small}>Add a picture
                  <input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) void add(f); }} /></label>}
              </div>
              {shots.length > 0 && (
                <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
                  {shots.map((s, i) => (
                    <li key={s.url} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a picture on this device */}
                      <img src={s.url} alt={`Screenshot ${i + 1}`} className="block h-20 w-24 rounded border border-[color:var(--p-border)] object-cover" />
                      <button type="button" disabled={busy} onClick={() => drop(s)} aria-label={`Remove screenshot ${i + 1}`} className="absolute right-0.5 top-0.5 grid size-7 cursor-pointer place-items-center rounded-full bg-black/70 text-lg leading-none text-white">×</button>
                    </li>
                  ))}
                </ul>
              )}
              {note && <p role="status" className={`!mb-0 mt-2 text-xs ${muted}`}>{note}</p>}
            </div>
            {!signedIn && (
              <label className="block"><span className={label}>Your name or email <span className={`font-normal ${muted}`}>(only if you&apos;d like an answer)</span></span>
                <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={160} className={input} /></label>
            )}
            {/* Bots fill this in; people can't see it. */}
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] size-px opacity-0" />
            {error && <p role="alert" className="!m-0 rounded-lg border border-[color:var(--p-error-border)] bg-[color:var(--p-error-bg)] px-3 py-2 text-sm text-[color:var(--p-error-text)]">{error}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button disabled={busy || !title.trim()} className={cta}>{busy ? "Sending…" : "Send"}</button>
              <span className={`min-w-0 flex-[1_1_12rem] text-xs ${muted}`}>The page you&apos;re on and your screen size go with it.</span>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

function Mine() {
  const [list, setList] = useState<MyReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    createClient().rpc("rep_mine").then(({ data, error }) => { if (gone) return; if (error) setFailed(true); else setList(data as MyReport[]); });
    return () => { gone = true; };
  }, []);
  if (failed) return <p role="alert" className="!m-0 text-sm">Couldn&apos;t load your reports. Try again in a minute.</p>;
  if (!list) return <p className={`!m-0 text-sm ${muted}`}>Loading…</p>;
  if (!list.length) return <p className={`!m-0 text-sm ${muted}`}>You haven&apos;t sent any yet.</p>;
  return (
    <ul className="m-0 grid list-none gap-0 p-0">
      {list.map((r) => (
        <li key={r.id} className="flex items-baseline justify-between gap-3 border-t border-[color:var(--p-border)] py-2.5 text-sm first:border-t-0">
          <span className="min-w-0 break-words"><b>{r.title}</b>
            <span className={`block text-xs ${muted}`}>{new Date(r.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}{r.n != null && <> · <a href={taskHref(r.n)}>{tsk(r.n)}</a></>}</span></span>
          <span className="shrink-0 rounded-full border border-[color:var(--p-border-strong)] px-2.5 py-0.5 text-xs font-semibold">{reportState(r.kind)}</span>
        </li>
      ))}
    </ul>
  );
}
