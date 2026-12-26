"use client";
// Small client forms used on the Team Events pages.
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { AUDIENCES, bytesLabel } from "@/lib/events";
import {
  decidePitch, finishMediaUpload, saveReflection, saveWrapup, signUp, startMediaUpload, type ActionState,
} from "../actions";
import { Field, btnCta, btnGhost, btnSmall, errorBox, inputCls, muted } from "./ui";

/** "✓ Saved" beside a Save button after a successful save, or the error. */
export function SavedNote({ state }: { state: ActionState }) {
  if (state.error) return <span role="alert" className="text-sm text-[color:var(--p-error-text)]">{state.error}</span>;
  if (state.ok) return <span role="status" className="text-sm font-semibold text-[#15803d] [[data-portal-theme=dark]_&]:text-[#7fc48c]">✓ {state.message ?? "Saved"}</span>;
  return null;
}

// ---------------------------------------------------------------------------
// Sign-up: pick who (me or my student), the shift and the role.
// ---------------------------------------------------------------------------
export interface SignupShift { id: string; label: string; time: string; full: boolean; left: number | null }
export interface SignupRole { id: string; name: string; note?: string }
export interface SignupPerson { id: string; name: string; kind: "member" | "helper"; taken: string[] }

export function SignupBox({ eventId, shifts, roles, people }: {
  eventId: string; shifts: SignupShift[]; roles: SignupRole[]; people: SignupPerson[];
}) {
  const [who, setWho] = useState(people[0]?.id ?? "");
  const person = people.find((p) => p.id === who) ?? people[0];
  const open = shifts.filter((s) => !person?.taken.includes(s.id));
  const [shift, setShift] = useState(open[0]?.id ?? "");
  const [role, setRole] = useState("");
  const [msg, setMsg] = useState<ActionState | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!person) return null;
  const shiftId = open.some((s) => s.id === shift) ? shift : open[0]?.id ?? "";
  const picked = open.find((s) => s.id === shiftId);

  if (!open.length) {
    return <p className={`text-sm ${muted}`}>{people.length > 1 ? `${person.name} is` : "You're"} signed up for every shift.</p>;
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {people.length > 1 && (
          <Field label="Who">
            <select className={inputCls} value={who} onChange={(e) => setWho(e.target.value)}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        {open.length > 1 && (
          <Field label="Shift">
            <select className={inputCls} value={shiftId} onChange={(e) => setShift(e.target.value)}>
              {open.map((s) => <option key={s.id} value={s.id}>{s.label} · {s.time}{s.full ? " (full: waitlist)" : s.left != null ? ` (${s.left} left)` : ""}</option>)}
            </select>
          </Field>
        )}
        {roles.length > 0 && person.kind === "member" && (
          <Field label="Role">
            <select className={inputCls} value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="">Anything that&apos;s needed</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.note ? ` (${r.note})` : ""}</option>)}
            </select>
          </Field>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending || !shiftId} className={`${btnCta} w-full sm:w-auto`}
          onClick={() => start(async () => {
            const r = await signUp(eventId, shiftId, person.id, role || null, person.kind);
            setMsg(r);
            router.refresh();
          })}>
          {pending ? "Signing up…" : picked?.full ? "Join the waitlist" : person.kind === "helper" ? "Sign up as an adult helper" : people.length > 1 && person.id !== people[0]!.id ? `Sign up ${person.name}` : "Sign me up"}
        </button>
        {msg && <span role="status" className={`text-sm ${msg.error ? "text-[color:var(--p-error-text)]" : muted}`}>{msg.error ?? msg.message}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pitch decision
// ---------------------------------------------------------------------------
export function PitchDecision({ id }: { id: string }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(decidePitch, {});
  const router = useRouter();
  useEffect(() => { if (state.ok) router.refresh(); }, [state, router]);
  return (
    <form onSubmit={submit} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Field label="Note to the person who pitched it (optional)">
        <textarea name="note" rows={2} maxLength={1000} className={inputCls} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button name="decision" value="approve" disabled={pending} className={btnCta}>Approve</button>
        <button name="decision" value="decline" disabled={pending} className={btnGhost}>Decline</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Reflection
// ---------------------------------------------------------------------------
export function ReflectionForm({ id, body, okToQuote }: { id: string; body: string; okToQuote: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveReflection, {});
  return (
    <form onSubmit={submit} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Field label="What did you do, and what did you take away from it?" hint="A few sentences is plenty. Organizers, mentors and Leads can read it.">
        <textarea name="body" rows={4} maxLength={3000} defaultValue={body} required className={inputCls} />
      </Field>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="ok_to_quote" defaultChecked={okToQuote} className="mt-1" />
        <span>OK to quote me in award essays and the team blog</span></label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : body ? "Save changes" : "Save reflection"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Wrap-up
// ---------------------------------------------------------------------------
export function WrapupForm({ id, reached, estimate, audience, outcome, partners, links, highlights, showHighlights }: {
  id: string; reached: number | null; estimate: boolean; audience: string[]; outcome: string; partners: string; links: string[]; highlights: string; showHighlights: boolean;
}) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveWrapup, {});
  return (
    <form onSubmit={submit} className="space-y-4">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-col gap-1">
        <label htmlFor="reached" className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">People reached</label>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="w-36"><input id="reached" type="number" name="reached" min={0} max={1000000} defaultValue={reached ?? ""} className={inputCls} /></div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[color:var(--p-text)]">
            <input type="checkbox" name="reached_estimate" defaultChecked={estimate} className="size-4 accent-[color:var(--p-cta-bg)]" /> This is an estimate
          </label>
        </div>
        <span className="text-xs text-[color:var(--p-text-faint)]">Kids at the demo, meals packed for, visitors at the booth…</span>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Who we reached</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {AUDIENCES.map((a) => (
            <label key={a} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="audience" value={a} defaultChecked={audience.includes(a)} /> {a}</label>
          ))}
        </div>
      </fieldset>
      <Field label="What happened" hint="One or two sentences for the Impact log and award write-ups.">
        <textarea name="outcome" rows={3} maxLength={2000} defaultValue={outcome} className={inputCls} />
      </Field>
      <Field label="Partners" hint="Organizations we worked with or for.">
        <input name="partners" maxLength={500} defaultValue={partners} className={inputCls} />
      </Field>
      <Field label="Links" hint="News stories, posts, a shared album. One per line.">
        <textarea name="media_links" rows={2} maxLength={3000} defaultValue={links.join("\n")} className={inputCls} />
      </Field>
      {showHighlights && (
        <Field label="Highlights and notes (team only)" hint="Shout-outs, what to do differently next time. Only organizers, mentors and Leads see this.">
          <textarea name="highlights" rows={3} maxLength={5000} defaultValue={highlights} className={inputCls} />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save wrap-up"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Photo and video upload, straight from the browser to the event's Drive folder.
// ---------------------------------------------------------------------------
type Job = { name: string; size: number; pct: number; error?: string; done?: boolean };

export function putFile(url: string, file: File, onPct: (n: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", file.type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) {
        try { resolve((JSON.parse(x.responseText) as { id: string }).id); } catch { reject(new Error("Google didn't say where the file went.")); }
      } else reject(new Error(`Upload failed (${x.status}).`));
    };
    x.onerror = () => reject(new Error("The connection dropped. Try again."));
    x.send(file);
  });
}

export function MediaUploader({ eventId, ready, canConnect = false }: { eventId: string; ready: boolean; canConnect?: boolean }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const busy = jobs.some((j) => !j.done && !j.error);
  const set = (i: number, p: Partial<Job>) => setJobs((js) => js.map((j, k) => (k === i ? { ...j, ...p } : j)));

  async function upload(files: FileList) {
    const list = Array.from(files);
    const base = jobs.length;
    setJobs((js) => [...js, ...list.map((f) => ({ name: f.name, size: f.size, pct: 0 }))]);
    for (const [k, f] of list.entries()) {
      const i = base + k;
      try {
        const r = await startMediaUpload(eventId, f.name, f.type || "application/octet-stream", f.size);
        if (r.error || !r.url) throw new Error(r.error ?? "Couldn't start the upload.");
        const fileId = await putFile(r.url, f, (pct) => set(i, { pct }));
        const done = await finishMediaUpload(eventId, fileId);
        if (done.error) throw new Error(done.error);
        set(i, { pct: 100, done: true });
      } catch (e) {
        set(i, { error: e instanceof Error ? e.message : "Upload failed." });
      }
    }
    router.refresh();
  }

  if (!ready) {
    return (
      <p className={`text-sm ${muted}`}>
        Photo and video uploads start once a Lead connects the team Google Drive{canConnect ? <> in <Link className="underline" href="/portal/events/admin/settings">Settings</Link></> : " in Settings"}.
      </p>
    );
  }
  return (
    <div>
      <input ref={input} type="file" accept="image/*,video/*" multiple className="sr-only" aria-label="Add photos and videos"
        onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }} />
      <button type="button" className={`${btnCta} w-full sm:w-auto`} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Uploading…" : "+ Add photos and videos"}
      </button>
      <p className={`mt-1 text-xs ${muted}`}>They go straight into the team Google Drive.</p>
      {jobs.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {jobs.map((j, i) => (
            <li key={i} className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{j.name} <span className={muted}>{bytesLabel(j.size)}</span></span>
                <span className={`shrink-0 ${j.error ? "text-[color:var(--p-error-text)]" : muted}`}>{j.error ? "Failed" : j.done ? "✓" : `${j.pct}%`}</span>
              </div>
              {j.error ? <p className="text-xs text-[color:var(--p-error-text)]">{j.error}</p> : !j.done && (
                <div className="mt-0.5 h-1.5 rounded bg-[color:var(--p-hint-bg)]"><div className="h-1.5 rounded bg-[color:var(--p-cta-bg)]" style={{ width: `${j.pct}%` }} /></div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export { btnSmall, errorBox };
