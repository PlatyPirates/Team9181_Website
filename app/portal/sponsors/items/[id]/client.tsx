"use client";
// Interactive pieces of an opportunity's page.
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { createClient } from "@/utils/supabase/client";
import ActionForm, { type FormState } from "../../_components/ActionForm";
import { Field, btnGhost, btnSmall, errorBox, faint, inputBase, inputCls, muted } from "../../_components/ui";
import {
  CADENCES, CATEGORIES, DECISIONS, DOC_TAGS, KINDS, METHODS, MONTHS, PRIORITIES, RELATIONSHIPS, ROUNDS, STEPS, STEP_STATUS, TOPICS,
  countWords, safeFileName, type ItemRow, type MoneyRow, type ResponseRow, type RetroRow,
} from "@/lib/funding";
import {
  addLink, deleteResponse, moveResponse, pasteResponses, recordDecision, recordSubmission, registerDocument, removeDocument,
  retagDocument, saveAbout, saveResponse, saveRetro, setStatus, toggleObligation, toggleTask, rollOver, setArchived,
  approveSuggestion, declineSuggestion, removeAssignee,
} from "../../actions";

type Act = () => Promise<FormState | void>;

/** A button that runs a server action and shows its error inline. */
export function ActButton({ action, children, className = btnSmall, confirmText, title }: {
  action: Act; children: ReactNode; className?: string; confirmText?: string; title?: string;
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <span className="inline-flex flex-col">
      <button type="button" className={className} disabled={pending} title={title}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          setErr("");
          start(async () => {
            const r = await action();
            if (r && r.error) setErr(r.error);
          });
        }}>
        {children}
      </button>
      {err && <span className="mt-1 max-w-xs text-xs text-[color:var(--p-error-text)]" role="alert">{err}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- steps

export function StepBar({ itemId, step, statusKey, canEdit, canDecide, statusOptions }: {
  itemId: string; step: number; statusKey: string; canEdit: boolean; canDecide: boolean;
  statusOptions: { key: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const go = (n: number) => {
    if (!canEdit) return;
    const target = STEP_STATUS[n];
    if (!target) { router.push(`?tab=after#decision`); return; }
    setErr("");
    start(async () => {
      const r = await setStatus(itemId, target);
      if (r.error) setErr(r.error);
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <ol className="portal-surface flex overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]" aria-label="Steps">
        {STEPS.map((label, k) => {
          const n = k + 1;
          const done = n < step;
          const cur = n === step;
          return (
            <li key={label} className="min-w-[104px] flex-1 border-r border-[color:var(--p-border)] last:border-r-0">
              <button type="button" disabled={!canEdit || pending || (n === 6 && !canDecide)} onClick={() => go(n)} aria-current={cur ? "step" : undefined}
                className={`relative flex w-full flex-col px-3 py-2 text-left disabled:cursor-default ${cur ? "bg-[color:var(--p-hint-bg)]" : canEdit ? "hover:bg-[color:var(--p-hint-bg)]" : ""}`}>
                <span className={`font-mono text-[0.6rem] uppercase tracking-[0.1em] ${faint}`}>Step {n}{done ? " ✓" : ""}</span>
                <span className={`text-sm font-semibold ${cur ? "text-[color:var(--p-accent)]" : done ? "text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : muted}`}>{label}</span>
                {cur && <span className="absolute inset-x-0 bottom-0 h-[3px] bg-[color:var(--p-cta-bg)]" />}
              </button>
            </li>
          );
        })}
      </ol>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={faint}>Or set the exact status:</span>
          <select aria-label="Status" className={`${inputBase} py-0.5 text-xs`} value={statusKey} disabled={pending}
            onChange={(e) => { const v = e.target.value; setErr(""); start(async () => { const r = await setStatus(itemId, v); if (r.error) setErr(r.error); }); }}>
            {statusOptions.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          {pending && <span className={muted}>Saving…</span>}
        </div>
      )}
      {err && <p className={errorBox} role="alert">{err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- checklist

export function TaskCheck({ itemId, taskId, done, label, canTick }: { itemId: string; taskId: string; done: boolean; label: string; canTick: boolean }) {
  const [on, setOn] = useState(done);
  const [pending, start] = useTransition();
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2">
      <input type="checkbox" className="size-4 shrink-0 accent-[#2f6b3a]" checked={on} disabled={!canTick || pending}
        onChange={(e) => { const v = e.target.checked; setOn(v); start(async () => { const r = await toggleTask(itemId, taskId, v); if (r.error) setOn(!v); }); }} />
      <span className={`min-w-0 ${on ? `line-through ${faint}` : ""}`}>{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------- Q&A

export function ResponseEditor({ itemId, r, canEdit, isNew, onDone }: {
  itemId: string; r?: ResponseRow; canEdit: boolean; isNew?: boolean; onDone?: () => void;
}) {
  const [answer, setAnswer] = useState(r?.answer ?? "");
  const [unit, setUnit] = useState<string>(r?.limit_unit ?? "none");
  const [limit, setLimit] = useState<string>(r?.limit_value ? String(r.limit_value) : "");
  const used = unit === "words" ? countWords(answer) : answer.length;
  const lim = parseInt(limit.replace(/,/g, ""), 10);
  const over = unit !== "none" && lim > 0 && used > lim;
  const action = async (prev: FormState, fd: FormData) => {
    const res = await saveResponse(itemId, prev, fd);
    if (res.ok && isNew) { setAnswer(""); onDone?.(); }
    return res;
  };
  return (
    <ActionForm action={action} submitLabel={isNew ? "Add question" : "Save answer"} disabled={!canEdit} resetOnSave={isNew}
      className="grid gap-3 sm:grid-cols-[1fr_160px_140px]"
      footer={!isNew && r && canEdit ? (
        <span className="ml-auto flex gap-2">
          <ActButton action={() => moveResponse(itemId, r.id, -1)} title="Move up">↑</ActButton>
          <ActButton action={() => moveResponse(itemId, r.id, 1)} title="Move down">↓</ActButton>
          <ActButton action={() => deleteResponse(itemId, r.id)} confirmText="Delete this question and answer?">Delete</ActButton>
        </span>
      ) : null}>
      {r && <input type="hidden" name="id" value={r.id} />}
      <Field label="Question, copied from the form">
        <input name="prompt" className={inputCls} defaultValue={r?.prompt} required maxLength={2000} />
      </Field>
      <Field label="Length limit">
        <span className="flex gap-1">
          <input name="limit_value" className={`${inputCls} w-20`} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} aria-label="Limit" />
          <select name="limit_unit" className={inputBase} value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit">
            <option value="none">none</option>
            <option value="words">words</option>
            <option value="chars">characters</option>
          </select>
        </span>
      </Field>
      <Field label="Stage">
        <select name="stage" className={inputCls} defaultValue={r?.stage ?? "draft"}>
          <option value="draft">Draft</option>
          <option value="review">Ready for review</option>
          <option value="final">Final</option>
        </select>
      </Field>
      <label className="flex flex-col gap-1 sm:col-span-3">
        <span className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Answer</span>
        <textarea name="answer" rows={6} className={`${inputCls} leading-relaxed`} value={answer} onChange={(e) => setAnswer(e.target.value)}
          placeholder="Paste exactly what was (or will be) submitted." />
        <span className={`self-end font-mono text-[0.7rem] ${over ? "font-semibold text-[color:var(--p-error-text)]" : muted}`}>
          {used.toLocaleString()}{unit !== "none" && lim > 0 ? ` / ${lim.toLocaleString()}` : ""} {unit === "words" ? "words" : "characters"}
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:col-span-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="in_bank" defaultChecked={r?.in_bank} className="size-4 accent-[color:var(--p-cta-bg)]" />
          Add to the Answer Library
        </label>
        <span className={`text-xs ${faint}`}>Topics:</span>
        {TOPICS.map((t) => (
          <label key={t} className="flex items-center gap-1 text-xs">
            <input type="checkbox" name="topics" value={t} defaultChecked={r?.topics?.includes(t)} /> {t}
          </label>
        ))}
      </div>
    </ActionForm>
  );
}

export function NewQuestion({ itemId, pastSeason = false }: { itemId: string; pastSeason?: boolean }) {
  const [mode, setMode] = useState<"" | "one" | "paste">("");
  if (!mode) {
    return (
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} onClick={() => setMode("one")}>+ Add a question from the form</button>
        <button type="button" className={btnGhost} onClick={() => setMode("paste")}>Paste a whole form</button>
        <a href={`/portal/sponsors/answers?for=${itemId}`} className={btnGhost}>Find a past answer</a>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-dashed border-[color:var(--p-border-strong)] p-4">
      {mode === "one" ? (
        <ResponseEditor itemId={itemId} canEdit isNew onDone={() => setMode("")} />
      ) : (
        <ActionForm action={(p, fd) => pasteResponses(itemId, p, fd)} submitLabel="Split into questions" resetOnSave>
          <Field label="Paste the questions and answers" hint={'Start each question with "Q:" (or Q1., Question 1:) and each answer with "A:". Each pair becomes its own row.'}>
            <textarea name="text" rows={10} className={inputCls} placeholder={"Q: Tell us about your team.\nA: The Platy Pirates are…\n\nQ: How will you use the funds?\nA: …"} />
          </Field>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" name="final" defaultChecked={pastSeason} className="size-4 accent-[color:var(--p-cta-bg)]" />
            These were already sent. Mark them final and add them to the Answer Library.
          </label>
        </ActionForm>
      )}
      <button type="button" className={`${btnSmall} mt-3`} onClick={() => setMode("")}>Cancel</button>
    </div>
  );
}

// ---------------------------------------------------------------- files

export function Uploader({ itemId, replaces }: { itemId: string; replaces?: { id: string; title: string; tag: string } }) {
  const [tag, setTag] = useState(replaces?.tag ?? "draft");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const upload = async (files: FileList | File[]) => {
    setErr("");
    const sb = createClient();
    for (const f of Array.from(files)) {
      if (f.size > 25 * 1024 * 1024) { setErr(`${f.name} is over 25 MB. Add a link to it instead.`); continue; }
      setBusy(`Uploading ${f.name}…`);
      const path = `items/${itemId}/${crypto.randomUUID()}/${safeFileName(f.name)}`;
      const { error } = await sb.storage.from("funding").upload(path, f, { contentType: f.type || "application/octet-stream" });
      if (error) { setErr(`${f.name}: ${error.message}`); continue; }
      const r = await registerDocument(itemId, { path, title: replaces?.title ?? f.name, mime: f.type, size: f.size, tag, replacesId: replaces?.id ?? null });
      if (r.error) setErr(r.error);
      if (replaces) break;
    }
    setBusy("");
  };
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}
      className={`flex flex-col items-center gap-2 rounded-xl border-[1.5px] border-dashed p-4 text-center text-sm ${drag ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border-strong)]"}`}>
      <span className={muted}>{replaces ? `Upload a new version of ${replaces.title}` : "Drop files here, or pick them"} · PDF, Word, Excel, images up to 25 MB</span>
      <span className="flex flex-wrap items-center justify-center gap-2">
        {!replaces && (
          <select className={inputBase} value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag">
            {DOC_TAGS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        )}
        <label className={`${btnGhost} cursor-pointer`}>
          Choose file{replaces ? "" : "s"}
          <input type="file" multiple={!replaces} className="sr-only" onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv,.rtf,image/*" />
        </label>
      </span>
      {busy && <span className={muted} role="status">{busy}</span>}
      {err && <span className="text-[color:var(--p-error-text)]" role="alert">{err}</span>}
    </div>
  );
}

export function DocTag({ itemId, docId, tag, canEdit }: { itemId: string; docId: string; tag: string; canEdit: boolean }) {
  const [pending, start] = useTransition();
  if (!canEdit) return <span className={`text-xs ${muted}`}>{DOC_TAGS.find((t) => t.key === tag)?.label}</span>;
  return (
    <select aria-label="Tag" className={`${inputBase} py-0.5 text-xs`} defaultValue={tag} disabled={pending}
      onChange={(e) => { const v = e.target.value; start(() => retagDocument(itemId, docId, v)); }}>
      {DOC_TAGS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
    </select>
  );
}

export function RemoveDoc({ itemId, docId }: { itemId: string; docId: string }) {
  return <ActButton action={() => removeDocument(itemId, docId)} confirmText="Remove this file? It stays recoverable for 30 days.">Remove</ActButton>;
}

export function LinkForm({ itemId }: { itemId: string }) {
  return (
    <ActionForm action={(p, fd) => addLink(itemId, p, fd)} submitLabel="Add link" resetOnSave className="grid gap-2 sm:grid-cols-[2fr_1.5fr_140px]">
      <Field label="Link (Google Drive, photo album, video)"><input name="url" className={inputCls} placeholder="https://drive.google.com/…" /></Field>
      <Field label="Title"><input name="title" className={inputCls} placeholder="Outreach photos 2026" /></Field>
      <Field label="Tag">
        <select name="tag" className={inputCls} defaultValue="supporting">
          {DOC_TAGS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </Field>
    </ActionForm>
  );
}

// ---------------------------------------------------------------- submissions

export function SubmissionForm({ itemId, people, meId, docs, answerCount }: {
  itemId: string; people: { id: string; name: string }[]; meId: string;
  docs: { id: string; title: string; tag: string }[]; answerCount: number;
}) {
  const now = new Date();
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(now).replace(" ", "T");
  return (
    <ActionForm action={(p, fd) => recordSubmission(itemId, p, fd)} submitLabel="Save submission (locks it)" resetOnSave className="grid gap-3 sm:grid-cols-2">
      <Field label="Submitted on (Central time)"><input type="datetime-local" name="submitted_at" className={inputCls} defaultValue={local} required /></Field>
      <Field label="Submitted by">
        <select name="submitted_by" className={inputCls} defaultValue={meId}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="How">
        <select name="method" className={inputCls} defaultValue="online">
          {METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Round">
        <select name="round" className={inputCls} defaultValue="full">
          {ROUNDS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
      </Field>
      <Field label="Confirmation number or reference" hint="From the confirmation email or page." wide>
        <input name="reference" className={inputCls} />
      </Field>
      <fieldset className="flex flex-col gap-1 sm:col-span-2">
        <legend className="mb-1 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Files sent</legend>
        {docs.length === 0 ? <span className={`text-sm ${muted}`}>No files on this record yet. Upload them in Files first, or add them afterwards.</span> : docs.map((d) => (
          <label key={d.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="doc" value={d.id} defaultChecked={d.tag !== "draft"} /> {d.title}
          </label>
        ))}
        <span className={`text-xs ${faint}`}>Ticked files are copied into this submission and tagged Submitted.</span>
      </fieldset>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="snapshot" defaultChecked={answerCount > 0} disabled={answerCount === 0} />
        Save a frozen copy of the {answerCount} answer{answerCount === 1 ? "" : "s"} on the Work tab
      </label>
      <Field label="Notes" wide hint="Anything odd about submitting: cut-off limits, portal problems, who confirmed.">
        <textarea name="notes" rows={2} className={inputCls} />
      </Field>
    </ActionForm>
  );
}

// ---------------------------------------------------------------- about

export function AboutForm({ item, money, funders, seasons, canEdit, amounts, canConfidential }: {
  item: ItemRow; money: MoneyRow | null; funders: { id: string; name: string }[]; seasons: string[];
  canEdit: boolean; amounts: boolean; canConfidential: boolean;
}) {
  const [recurring, setRecurring] = useState(item.recurring);
  const m = (n: number | null | undefined) => (n == null ? "" : String(n));
  return (
    <ActionForm action={(p, fd) => saveAbout(item.id, p, fd)} disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Funder">
        <select name="funder_id" className={inputCls} defaultValue={item.funder_id}>
          {funders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </Field>
      <Field label="Title" hint="The funder's own name for the program."><input name="title" className={inputCls} defaultValue={item.title} required /></Field>
      <Field label="Kind">
        <select name="kind" className={inputCls} defaultValue={item.kind}>
          {KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
        </select>
      </Field>
      <Field label="Season">
        <select name="season" className={inputCls} defaultValue={item.season}>
          {seasons.map((s) => <option key={s} value={s}>{s.replace("-", "–")}</option>)}
        </select>
      </Field>
      <Field label="Priority">
        <select name="priority" className={inputCls} defaultValue={item.priority}>
          {PRIORITIES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </Field>
      <Field label="Where to apply"><input name="apply_url" className={inputCls} defaultValue={item.apply_url ?? ""} placeholder="https://…" /></Field>
      <Field label="Which account we use" hint="Never type a password here. Say who holds it." wide>
        <input name="account_hint" className={inputCls} defaultValue={item.account_hint ?? ""} placeholder="team@platypirates.org (Lead Coach 1 has the password)" />
      </Field>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="recurring" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} className="size-4 accent-[color:var(--p-cta-bg)]" />
          Comes back every season
        </label>
        {recurring && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="How often">
              <select name="cadence" className={inputCls} defaultValue={item.cadence ?? "yearly"}>
                {CADENCES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Usually opens">
              <select name="usual_open_month" className={inputCls} defaultValue={item.usual_open_month ?? ""}>
                <option value="">–</option>
                {MONTHS.map((mo, k) => <option key={mo} value={k + 1}>{mo}</option>)}
              </select>
            </Field>
            <Field label="Usually due">
              <select name="usual_due_month" className={inputCls} defaultValue={item.usual_due_month ?? ""}>
                <option value="">–</option>
                {MONTHS.map((mo, k) => <option key={mo} value={k + 1}>{mo}</option>)}
              </select>
            </Field>
          </div>
        )}
      </div>
      {amounts && (
        <>
          <Field label="Amount offered" lock="amounts">
            <span className="flex items-center gap-2">
              <input name="amount_min" className={inputCls} inputMode="decimal" defaultValue={m(money?.amount_min)} placeholder="min" aria-label="Minimum offered" />
              <span>to</span>
              <input name="amount_max" className={inputCls} inputMode="decimal" defaultValue={m(money?.amount_max)} placeholder="max" aria-label="Maximum offered" />
            </span>
          </Field>
          <Field label="We're asking for" lock="amounts"><input name="amount_requested" className={inputCls} inputMode="decimal" defaultValue={m(money?.amount_requested)} /></Field>
        </>
      )}
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">What it pays for</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {CATEGORIES.map((c) => (
            <label key={c} className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="categories" value={c} defaultChecked={item.categories.includes(c)} /> {c}</label>
          ))}
        </div>
      </fieldset>
      <Field label="Eligibility notes" hint="How we qualify, fiscal sponsor, rules." wide>
        <textarea name="eligibility" rows={3} className={inputCls} defaultValue={item.eligibility ?? ""} />
      </Field>
      {canConfidential && (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="confidential" defaultChecked={item.confidential} className="mt-1 size-4 accent-[color:var(--p-cta-bg)]" />
          <span>Confidential <span className={`block text-xs ${faint}`}>Only people assigned and people with Confidential access can open it.</span></span>
        </label>
      )}
    </ActionForm>
  );
}

// ---------------------------------------------------------------- decision

export function DecisionForm({ item, money, canDecide, amounts }: { item: ItemRow; money: MoneyRow | null; canDecide: boolean; amounts: boolean }) {
  const m = (n: number | null | undefined) => (n == null ? "" : String(n));
  return (
    <ActionForm action={(p, fd) => recordDecision(item.id, p, fd)} disabled={!canDecide} submitLabel="Save decision" className="grid gap-4 sm:grid-cols-2">
      <Field label="Decision">
        <select name="decision" className={inputCls} defaultValue={item.decision ?? ""}>
          <option value="">Not decided yet</option>
          {DECISIONS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
        </select>
      </Field>
      <Field label="Decision date"><input type="date" name="decision_date" className={inputCls} defaultValue={item.decision_date ?? ""} /></Field>
      {amounts && (
        <>
          <Field label="Amount awarded" lock="amounts"><input name="amount_awarded" className={inputCls} inputMode="decimal" defaultValue={m(money?.amount_awarded)} /></Field>
          <Field label="Paid to" lock="amounts" hint="Which account the money went into.">
            <input name="paid_to" className={inputCls} defaultValue={money?.paid_to ?? ""} list="paid-to-options" />
            <datalist id="paid-to-options"><option value="School district activity account" /><option value="Booster club" /></datalist>
          </Field>
          <Field label="In-kind value" lock="amounts"><input name="inkind_value" className={inputCls} inputMode="decimal" defaultValue={m(money?.inkind_value)} /></Field>
          <Field label="In-kind description"><input name="inkind_desc" className={inputCls} defaultValue={money?.inkind_desc ?? ""} placeholder="CNC machine time, 40 hours" /></Field>
        </>
      )}
      <Field label="Funds received on"><input type="date" name="funds_received_on" className={inputCls} defaultValue={item.funds_received_on ?? ""} /></Field>
      <Field label="Grant period">
        <span className="flex items-center gap-2">
          <input type="date" name="period_start" className={inputCls} defaultValue={item.period_start ?? ""} aria-label="Period start" />
          <span>to</span>
          <input type="date" name="period_end" className={inputCls} defaultValue={item.period_end ?? ""} aria-label="Period end" />
        </span>
      </Field>
      <Field label="Spending rules" hint="What the money can and can't be used for." wide>
        <textarea name="spending_rules" rows={2} className={inputCls} defaultValue={item.spending_rules ?? ""} />
      </Field>
      <Field label="What the reviewers said" wide>
        <textarea name="reviewer_feedback" rows={3} className={inputCls} defaultValue={item.reviewer_feedback ?? ""} />
      </Field>
    </ActionForm>
  );
}

export function ObligationCheck({ itemId, id, done }: { itemId: string; id: string; done: boolean }) {
  const [on, setOn] = useState(done);
  const [pending, start] = useTransition();
  return (
    <input type="checkbox" aria-label="Done" className="size-4 accent-[#2f6b3a]" checked={on} disabled={pending}
      onChange={(e) => { const v = e.target.checked; setOn(v); start(async () => { const r = await toggleObligation(itemId, id, v); if (r.error) setOn(!v); }); }} />
  );
}

// ---------------------------------------------------------------- retro

export function RetroForm({ itemId, retro, canEdit }: { itemId: string; retro: RetroRow | null; canEdit: boolean }) {
  return (
    <ActionForm action={(p, fd) => saveRetro(itemId, p, fd)} disabled={!canEdit} submitLabel="Save handoff notes" className="grid gap-4 sm:grid-cols-2">
      <Field label="What went well" wide><textarea name="went_well" rows={3} className={inputCls} defaultValue={retro?.went_well ?? ""} /></Field>
      <Field label="What we'd do differently" wide><textarea name="change_next" rows={3} className={inputCls} defaultValue={retro?.change_next ?? ""} /></Field>
      <Field label="Roughly how many hours did it take?" hint="Everyone together. A guess is fine.">
        <input name="hours_spent" type="number" min={0} className={inputCls} defaultValue={retro?.hours_spent ?? ""} />
      </Field>
      <fieldset>
        <legend className="mb-1 font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">Was it worth the effort?</legend>
        <div className="flex gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer">
              <input type="radio" name="worth_it" value={n} defaultChecked={retro?.worth_it === n} className="peer sr-only" />
              <span className="grid size-8 place-items-center rounded-md border border-[color:var(--p-border-strong)] font-mono text-sm peer-checked:bg-[color:var(--p-cta-bg)] peer-checked:text-[color:var(--p-cta-text)] peer-focus-visible:ring-2 peer-focus-visible:ring-[color:var(--p-accent)]">{n}</span>
            </label>
          ))}
        </div>
        <span className={`text-xs ${faint}`}>1 = not worth it, 5 = do this every year.</span>
      </fieldset>
      <Field label="Apply again next season?">
        <select name="reapply" className={inputCls} defaultValue={retro?.reapply ?? ""}>
          <option value="">–</option><option value="yes">Yes</option><option value="maybe">Maybe</option><option value="no">No</option>
        </select>
      </Field>
      <Field label="How's the relationship?">
        <select name="relationship" className={inputCls} defaultValue={retro?.relationship ?? ""}>
          <option value="">–</option>
          {RELATIONSHIPS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
        </select>
      </Field>
      <Field label="Tips for next year" hint="Shown at the top of next season's record. Write it for a student who has never seen this grant." wide>
        <textarea name="tips_next_year" rows={3} className={inputCls} defaultValue={retro?.tips_next_year ?? ""} />
      </Field>
    </ActionForm>
  );
}

// ---------------------------------------------------------------- small actions

export const RollOverButton = ({ itemId, season }: { itemId: string; season: string }) => (
  <ActButton action={() => rollOver(itemId)} className={btnGhost}>Roll over to {season.replace("-", "–")}</ActButton>
);
export const ArchiveButton = ({ itemId, archived }: { itemId: string; archived: boolean }) => (
  <ActButton action={() => setArchived(itemId, !archived)} confirmText={archived ? undefined : "Archive this record? It disappears from lists but nothing is deleted."}>
    {archived ? "Restore" : "Archive"}
  </ActButton>
);
export const ApproveButtons = ({ itemId }: { itemId: string }) => (
  <span className="flex gap-2">
    <ActButton action={() => approveSuggestion(itemId)} className={btnSmall}>Approve as prospect</ActButton>
    <ActButton action={() => declineSuggestion(itemId)} className={btnSmall}>Not pursuing</ActButton>
  </span>
);
export const RemovePerson = ({ itemId, userId, self }: { itemId: string; userId: string; self: boolean }) => (
  <ActButton action={() => removeAssignee(itemId, userId)} className={`text-xs ${muted} hover:text-[color:var(--p-accent)]`}
    confirmText={self ? "Take yourself off this record?" : undefined} title={self ? "Leave" : "Remove"}>×</ActButton>
);
