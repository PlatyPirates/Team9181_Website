"use client";
// The form for a robot problem: what's wrong, where, and how bad. Members without Pit Crew use the same one for a report.
import { useState, type FormEvent } from "react";
import { Btn, field, lbl, muted, Note } from "@/app/scout/_components/ui";
import { matchName } from "@/lib/scouting";
import { shrinkPhoto } from "@/lib/receipt-photo";
import { SEVERITIES, SEVERITY, type Problem, type Severity } from "@/lib/pit-crew";
import { useCrew } from "./state";

export function PhotoButton({ onPhoto, label = "📷 Add a photo" }: { onPhoto: (b: Blob) => Promise<void> | void; label?: string }) {
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      for (const f of Array.from(files)) {
        const small = await shrinkPhoto(f, 350);
        if (small.type !== "image/jpeg") throw new Error("This phone can't open that photo. Take it again with this button.");
        await onPhoto(small);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : "That photo didn't save."); }
    setBusy(false);
  };
  return (
    <>
      <label className="portal-surface inline-flex min-h-[48px] cursor-pointer items-center rounded-2xl border-2 border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-4 font-bold focus-within:outline-2">
        {busy ? "Saving…" : label}<input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </label>
      {err && <Note bad>{err}</Note>}
    </>
  );
}

export function ProblemForm({ had, onDone, onCancel }: { had?: Problem; onDone: (id: string) => void; onCancel?: () => void }) {
  const { crew, change, addPhoto, next, last, token } = useCrew();
  // Most problems show up in the match on the field now, or the one we just played.
  const [f, setF] = useState({ title: had?.title ?? "", detail: had?.detail ?? "", area: had?.area ?? "", severity: had?.severity ?? null as Severity | null, match: had ? had.match ?? "" : (next?.state === "field" ? next.key : last?.key) ?? "" });
  const [pics, setPics] = useState<{ blob: Blob; url: string }[]>([]);
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return setErr("Say what's wrong in a few words.");
    if (!f.severity) return setErr("Pick how bad it is.");
    setBusy(true); setErr(null);
    const id = had?.id ?? crypto.randomUUID(), all = { problem: id, title: f.title.trim(), detail: f.detail.trim(), area: f.area, severity: f.severity, match: f.match || null };
    try {
      await change(had ? { k: "edit", ...all } : { k: "add", ...all, event: crew.event?.id ?? null });
      for (const p of pics) { await addPhoto(id, p.blob); URL.revokeObjectURL(p.url); }
      onDone(id);
    } catch (x) { setErr(`Couldn't save on this device. ${x instanceof Error ? x.message : ""}`); setBusy(false); }
  };
  const matches = f.match && !crew.matches.includes(f.match) ? [...crew.matches, f.match] : crew.matches;
  return (
    <form onSubmit={go} className="grid gap-5">
      <label className="grid gap-1.5"><span className={lbl}>What&apos;s wrong?</span>
        <input className={field} maxLength={120} value={f.title} placeholder="Intake stops halfway" onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
      <fieldset className="m-0 min-w-0 border-0 p-0"><legend className={`mb-1.5 ${lbl}`}>How bad is it?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {SEVERITIES.map((s) => {
            const on = f.severity === s, x = SEVERITY[s];
            return <button key={s} type="button" aria-pressed={on} onClick={() => setF({ ...f, severity: s })} style={{ borderColor: x.color, ...(on && { background: x.color }) }} className={`min-h-[60px] touch-manipulation rounded-2xl border-[3px] px-3 py-2 text-left leading-tight ${on ? "text-white" : ""}`}><b className="block">{x.label}</b><span className="text-sm">{x.hint}</span></button>;
          })}
        </div>
      </fieldset>
      <fieldset className="m-0 min-w-0 border-0 p-0"><legend className={`mb-1.5 ${lbl}`}>Which part of the robot?</legend>
        <div className="flex flex-wrap gap-2">{(f.area && !crew.areas.includes(f.area) ? [...crew.areas, f.area] : crew.areas).map((a) => <Btn key={a} on={f.area === a} className="!min-h-[44px] !rounded-full" onClick={() => setF({ ...f, area: f.area === a ? "" : a })}>{a}</Btn>)}</div>
      </fieldset>
      {matches.length > 0 && <label className="grid gap-1.5"><span className={lbl}>Which match?</span>
        <select className={field} value={f.match} onChange={(e) => setF({ ...f, match: e.target.value })}><option value="">Not in a match</option>{matches.map((k) => <option key={k} value={k}>{matchName(k)}</option>)}</select></label>}
      <label className="grid gap-1.5"><span className={lbl}>More about it</span>
        <textarea className={field} rows={3} maxLength={2000} value={f.detail} placeholder="What you saw, and when" onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
      {!had && (token ? <p className={`mb-0 text-sm ${muted}`}>Photos need a phone that&apos;s signed in to the portal.</p> : (
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture on this device, not a file on the website */}
          {pics.map((p) => <img key={p.url} src={p.url} alt="New photo" className="size-20 rounded-xl object-cover" />)}
          {pics.length < 4 && <PhotoButton onPhoto={(blob) => setPics((all) => [...all, { blob, url: URL.createObjectURL(blob) }])} />}
        </div>
      ))}
      {err && <Note bad>{err}</Note>}
      <div className="flex flex-wrap gap-3"><Btn main type="submit" disabled={busy} className="flex-1">{had ? "Save" : crew.can.edit ? "Add to the list" : "Send to the pit crew"}</Btn>{onCancel && <Btn onClick={onCancel}>Cancel</Btn>}</div>
    </form>
  );
}
