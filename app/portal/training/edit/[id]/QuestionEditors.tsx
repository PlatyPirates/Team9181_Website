"use client";
// Editors for quiz, check-for-understanding, hands-on task and shared-section blocks.
import { useEffect, useState } from "react";
import RichEditor from "./RichEditor";
import { BlockView, type UrlMap } from "@/components/training/Blocks";
import { loadEmbed } from "../../actions";
import { EVIDENCE_MODES, QUESTION_KINDS, newId, newQuestion, type Block, type EvidenceMode, type Question, type QuestionKind } from "@/lib/training";

const base = "rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)] placeholder:text-[color:var(--p-text-faint)]";
const field = `w-full ${base}`;
const small = "rounded border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-2 py-1 text-xs text-[color:var(--p-accent)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-40";
const label = "font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";

/** Switch a question to another kind, keeping what still fits. */
function rekind(q: Question, kind: QuestionKind): Question {
  if (kind === q.kind) return q;
  const fresh = newQuestion(kind);
  if (kind === "short" || kind === "truefalse" || q.kind === "short" || q.kind === "truefalse") {
    return { ...fresh, id: q.id, prompt: q.prompt, explanation: q.explanation };
  }
  // single <-> multi: keep options; single keeps only the first correct one.
  const first = q.options.findIndex((o) => o.correct);
  const options = kind === "single" ? q.options.map((o, i) => ({ ...o, correct: i === Math.max(0, first) })) : q.options;
  return { ...q, kind, options };
}

export function QuestionEditor({ q, onChange, readOnly, n, onRemove, onMove }: {
  q: Question; onChange: (q: Question) => void; readOnly: boolean; n?: number;
  onRemove?: () => void; onMove?: (dir: -1 | 1) => void;
}) {
  const setOpt = (i: number, patch: Partial<Question["options"][number]>) =>
    onChange({ ...q, options: q.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const markCorrect = (i: number, on: boolean) =>
    onChange({ ...q, options: q.options.map((o, j) => ({ ...o, correct: q.kind === "multi" ? (j === i ? on : !!o.correct) : j === i })) });
  const noAnswer = q.kind === "short" ? !(q.accepted ?? []).some((a) => a.trim()) : !q.options.some((o) => o.correct);

  return (
    <div className="grid gap-2 rounded-lg border border-[color:var(--p-border)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        {n !== undefined && <b className="text-sm text-[color:var(--p-text-muted)]">Q{n}</b>}
        <select value={q.kind} disabled={readOnly} onChange={(e) => onChange(rekind(q, e.target.value as QuestionKind))} className={`${base}`} aria-label="Question type">
          {QUESTION_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        <span className="flex-1" />
        {onMove && !readOnly && (
          <>
            <button type="button" className={small} onClick={() => onMove(-1)} aria-label="Move question up">↑</button>
            <button type="button" className={small} onClick={() => onMove(1)} aria-label="Move question down">↓</button>
          </>
        )}
        {onRemove && !readOnly && <button type="button" className={small} onClick={onRemove}>Remove</button>}
      </div>
      <textarea value={q.prompt} readOnly={readOnly} rows={2} onChange={(e) => onChange({ ...q, prompt: e.target.value })}
        placeholder="Question" className={field} aria-label="Question" />

      {q.kind === "short" ? (
        <div className="grid gap-1">
          <span className={label}>Accepted answers (case and spaces don&apos;t matter)</span>
          {(q.accepted ?? [""]).map((a, i) => (
            <div key={i} className="flex gap-2">
              <input value={a} readOnly={readOnly} className={field} placeholder="e.g. Allen key"
                onChange={(e) => onChange({ ...q, accepted: (q.accepted ?? []).map((x, j) => (j === i ? e.target.value : x)) })} />
              {!readOnly && (q.accepted ?? []).length > 1 && (
                <button type="button" className={small} onClick={() => onChange({ ...q, accepted: (q.accepted ?? []).filter((_, j) => j !== i) })} aria-label="Remove answer">✕</button>
              )}
            </div>
          ))}
          {!readOnly && <button type="button" className={`${small} w-fit`} onClick={() => onChange({ ...q, accepted: [...(q.accepted ?? []), ""] })}>+ Another accepted answer</button>}
        </div>
      ) : (
        <div className="grid gap-1">
          <span className={label}>{q.kind === "multi" ? "Options (tick every right one)" : "Options (pick the right one)"}</span>
          {q.options.map((o, i) => (
            <div key={o.id} className="flex items-center gap-2">
              <input type={q.kind === "multi" ? "checkbox" : "radio"} name={`correct-${q.id}`} checked={!!o.correct} disabled={readOnly}
                onChange={(e) => markCorrect(i, e.target.checked)} aria-label="Right answer" title="Right answer" />
              <input value={o.text} readOnly={readOnly || q.kind === "truefalse"} className={field} placeholder={`Option ${i + 1}`}
                onChange={(e) => setOpt(i, { text: e.target.value })} />
              {!readOnly && q.kind !== "truefalse" && q.options.length > 2 && (
                <button type="button" className={small} onClick={() => onChange({ ...q, options: q.options.filter((_, j) => j !== i) })} aria-label="Remove option">✕</button>
              )}
            </div>
          ))}
          {!readOnly && q.kind !== "truefalse" && q.options.length < 12 && (
            <button type="button" className={`${small} w-fit`} onClick={() => onChange({ ...q, options: [...q.options, { id: newId("o"), text: "" }] })}>+ Option</button>
          )}
        </div>
      )}
      {noAnswer && <p className="text-xs text-[color:var(--p-error-text)]">Mark the right answer, or nobody can get this one right.</p>}
      <input value={q.explanation ?? ""} readOnly={readOnly} onChange={(e) => onChange({ ...q, explanation: e.target.value })}
        placeholder="Why it's right (shown after answering, optional)" className={field} />
    </div>
  );
}

type SetFn = (patch: Partial<Block>) => void;

export function QuizEditor({ b, set, readOnly }: { b: Extract<Block, { type: "quiz" }>; set: SetFn; readOnly: boolean }) {
  const setQs = (questions: Question[]) => set({ questions } as Partial<Block>);
  const moveQ = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= b.questions.length) return;
    const next = b.questions.slice();
    [next[i], next[j]] = [next[j]!, next[i]!];
    setQs(next);
  };
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <input value={b.title} readOnly={readOnly} onChange={(e) => set({ title: e.target.value } as Partial<Block>)} placeholder="Quiz title" className={`${field} font-semibold`} />
        <select value={b.mode} disabled={readOnly} onChange={(e) => set({ mode: e.target.value === "practice" ? "practice" : "graded" } as Partial<Block>)} className={field} aria-label="Graded or practice">
          <option value="graded">Graded (must pass)</option>
          <option value="practice">Practice (not graded)</option>
        </select>
        {b.mode === "graded" && (
          <label className="flex items-center gap-1 whitespace-nowrap text-sm text-[color:var(--p-text-muted)]">
            Pass at
            <input type="number" min={1} max={100} value={b.pass_pct} readOnly={readOnly} className={`${base} w-16`}
              onChange={(e) => set({ pass_pct: Math.max(1, Math.min(100, Number(e.target.value) || 80)) } as Partial<Block>)} />%
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm text-[color:var(--p-text-muted)]">
        <label className="flex items-center gap-1 whitespace-nowrap">
          Ask
          <select value={b.draw ?? 0} disabled={readOnly} className={`${base}`}
            onChange={(e) => set({ draw: Number(e.target.value) || null } as Partial<Block>)}>
            <option value={0}>all {b.questions.length}</option>
            {b.questions.slice(1).map((_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
          question{b.draw === 1 ? "" : "s"} each try
        </label>
        {b.mode === "graded" && (
          <label className="flex items-center gap-1 whitespace-nowrap">
            Tries
            <select value={b.max_attempts ?? 0} disabled={readOnly} className={base}
              onChange={(e) => set({ max_attempts: Number(e.target.value) || null } as Partial<Block>)}>
              <option value={0}>unlimited</option>
              {[1, 2, 3, 4, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={b.shuffle} disabled={readOnly} onChange={(e) => set({ shuffle: e.target.checked } as Partial<Block>)} /> Shuffle order
        </label>
      </div>
      {b.draw ? (
        <p className="text-xs text-[color:var(--p-text-faint)]">Each try draws {b.draw} of the {b.questions.length} questions, favoring ones the learner didn&apos;t get last time, so retries mix in new questions.</p>
      ) : b.mode === "graded" && b.questions.length < 4 ? (
        <p className="text-xs text-[color:var(--p-text-faint)]">Tip: write more questions than you ask, then pick a number above, so every retry mixes in new ones.</p>
      ) : null}
      {b.questions.map((q, i) => (
        <QuestionEditor key={q.id} q={q} n={i + 1} readOnly={readOnly}
          onChange={(nq) => setQs(b.questions.map((x) => (x.id === q.id ? nq : x)))}
          onRemove={b.questions.length > 1 ? () => setQs(b.questions.filter((x) => x.id !== q.id)) : undefined}
          onMove={(dir) => moveQ(i, dir)} />
      ))}
      {!readOnly && b.questions.length < 100 && (
        <div className="flex flex-wrap gap-1">
          {QUESTION_KINDS.map((k) => (
            <button key={k.value} type="button" className={small} onClick={() => setQs([...b.questions, newQuestion(k.value)])}>+ {k.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function CheckEditor({ b, set, readOnly }: { b: Extract<Block, { type: "check" }>; set: SetFn; readOnly: boolean }) {
  return (
    <div className="grid gap-2">
      <p className="text-xs text-[color:var(--p-text-faint)]">Learners answer and see right away whether they got it. Not graded and doesn&apos;t count toward completion.</p>
      <QuestionEditor q={b.question} readOnly={readOnly} onChange={(question) => set({ question } as Partial<Block>)} />
    </div>
  );
}

export function TaskEditor({ b, set, readOnly }: { b: Extract<Block, { type: "task" }>; set: SetFn; readOnly: boolean }) {
  return (
    <div className="grid gap-2">
      <input value={b.title} readOnly={readOnly} onChange={(e) => set({ title: e.target.value } as Partial<Block>)}
        placeholder="Task, e.g. Crimp and test a PWM cable" className={`${field} font-semibold`} />
      <RichEditor value={b.instructions} readOnly={readOnly} onChange={(instructions) => set({ instructions } as Partial<Block>)}
        placeholder="What to do, and what the mentor will check" />
      <div className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--p-text-muted)]">
        <span>Evidence:</span>
        {EVIDENCE_MODES.map((m) => (
          <label key={m.value} className="flex items-center gap-1">
            <input type="radio" name={`ev-${b.id}`} checked={b.evidence === m.value} disabled={readOnly}
              onChange={() => set({ evidence: m.value as EvidenceMode } as Partial<Block>)} /> {m.label}
          </label>
        ))}
      </div>
      <p className="text-xs text-[color:var(--p-text-faint)]">The module completes only after a mentor (or Captain with Sign off) confirms this task.</p>
    </div>
  );
}

export function EmbedEditor({ b, set, readOnly, modules, urls, addUrl }: {
  b: Extract<Block, { type: "embed" }>; set: SetFn; readOnly: boolean;
  modules: { id: string; title: string }[]; urls: UrlMap; addUrl: (path: string, url: string) => void;
}) {
  const [sections, setSections] = useState<{ id: string; title: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!b.module_id) return;
    let alive = true;
    void loadEmbed(b.module_id).then((r) => { if (alive) { setSections(r.sections ?? []); setErr(r.error ?? null); } });
    return () => { alive = false; };
  }, [b.module_id]);
  const pickSection = async (sectionId: string) => {
    set({ section_id: sectionId, resolved: null } as Partial<Block>);
    if (!sectionId) return;
    const r = await loadEmbed(b.module_id, sectionId);
    if (r.error) return setErr(r.error);
    for (const [k, v] of Object.entries(r.urls ?? {})) addUrl(k, v);
    set({ section_id: sectionId, resolved: r.resolved ?? null } as Partial<Block>);
  };
  return (
    <div className="grid gap-2">
      <p className="text-xs text-[color:var(--p-text-faint)]">Shows a section of another published module here, always its latest version. Quizzes, checks and tasks in it are left out.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <select value={b.module_id} disabled={readOnly} className={field} aria-label="Module"
          onChange={(e) => { setSections(null); set({ module_id: e.target.value, section_id: "", resolved: null } as Partial<Block>); }}>
          <option value="">Pick a module…</option>
          {modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select>
        <select value={b.section_id} disabled={readOnly || !b.module_id || !sections} className={field} aria-label="Section"
          onChange={(e) => void pickSection(e.target.value)}>
          <option value="">{b.module_id && !sections ? "Loading…" : "Pick a section…"}</option>
          {(sections ?? []).map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
      </div>
      {err && <p className="text-xs text-[color:var(--p-error-text)]">{err}</p>}
      {b.resolved && (
        <div className="max-h-64 overflow-auto rounded border border-[color:var(--p-border)] p-2 opacity-80">
          <BlockView b={b} urls={urls} />
        </div>
      )}
    </div>
  );
}
