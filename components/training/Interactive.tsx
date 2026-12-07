"use client";
// Quizzes, checks for understanding and hands-on tasks in the module player.
// Live: graded in the database through server actions (learners never get the
// answer keys). Preview (editor): graded locally from the draft.
import { createContext, useContext, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import RichText from "./RichText";
import {
  answered, fmtSize, gradeLocal, shortDate,
  type Block, type QResult, type Question,
} from "@/lib/training";
import { checkAnswer, claimTask, quizStart, quizSubmit } from "@/app/portal/training/actions";

export interface QuizState { passed: boolean; best: number | null; tries: number }
export interface ClaimState {
  status: "pending" | "approved" | "sent_back";
  note: string | null;
  evidenceUrl: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}
export interface BlockStates { quiz: Record<string, QuizState>; claim: Record<string, ClaimState> }

export interface PlayCtx {
  /** live = record attempts; preview = editor preview, graded locally; off = read only. */
  mode: "live" | "preview" | "off";
  moduleId: string;
  meId: string;
  uploadMb: number;
  states: BlockStates;
  setQuiz: (id: string, q: QuizState) => void;
  setClaim: (id: string, c: ClaimState) => void;
  onStatus: (status: string | null | undefined) => void;
}

const Ctx = createContext<PlayCtx | null>(null);
export const PlayProvider = Ctx.Provider;

const box = "portal-surface mt-5 rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] p-4 sm:p-5";
const kicker = "font-mono text-[0.62rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]";
const cta = "rounded border-2 border-[color:var(--p-cta-bg)] bg-[color:var(--p-cta-bg)] px-4 py-2 text-sm font-bold text-[color:var(--p-cta-text)] hover:bg-[color:var(--p-cta-hover-bg)] disabled:opacity-50";
const ghost = "rounded border border-[color:var(--p-border-strong)] px-3 py-2 text-sm text-[color:var(--p-text)] hover:bg-[color:var(--p-hint-bg)] disabled:opacity-50";
const field = "w-full rounded border border-[color:var(--p-border)] bg-[color:var(--p-input-bg)] px-2 py-1.5 text-sm text-[color:var(--p-text)]";
const okText = "text-[#2f6b3a] dark:text-[#7fc78d]";
const badText = "text-[color:var(--p-error-text)]";

type Answer = string | string[];

function QuestionView({ q, n, value, onChange, result, disabled }: {
  q: Question; n?: number; value: Answer | undefined; onChange: (v: Answer) => void; result?: QResult; disabled?: boolean;
}) {
  const name = `q-${q.id}-${n ?? 0}`;
  const right = new Set(result?.correct_options ?? []);
  return (
    <fieldset className="mt-4 first:mt-2" disabled={disabled}>
      <legend className="font-semibold text-[color:var(--p-text)]">
        {n !== undefined && <span className="mr-1 text-[color:var(--p-text-faint)]">{n}.</span>}
        {q.prompt || <i className="text-[color:var(--p-text-faint)]">No question text yet</i>}
        {q.kind === "multi" && <span className="ml-1 text-xs font-normal text-[color:var(--p-text-muted)]">(pick all that apply)</span>}
      </legend>
      {q.kind === "short" ? (
        <input className={`${field} mt-2 max-w-md`} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)}
          placeholder="Your answer" aria-label="Your answer" />
      ) : (
        <div className="mt-2 grid gap-1">
          {q.options.map((o) => {
            const chosen = q.kind === "multi" ? Array.isArray(value) && value.includes(o.id) : value === o.id;
            const mark = result ? (right.has(o.id) ? "✓" : chosen ? "✗" : "") : "";
            return (
              <label key={o.id} className={`flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 text-sm ${chosen ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)]" : "border-[color:var(--p-border)]"} ${result && right.has(o.id) ? "!border-[#2f6b3a]" : ""}`}>
                <input type={q.kind === "multi" ? "checkbox" : "radio"} name={name} checked={chosen} className="mt-0.5"
                  onChange={(e) => {
                    if (q.kind !== "multi") return onChange(o.id);
                    const cur = new Set(Array.isArray(value) ? value : []);
                    if (e.target.checked) cur.add(o.id); else cur.delete(o.id);
                    onChange(Array.from(cur));
                  }} />
                <span className="flex-1 text-[color:var(--p-text)]">{o.text || <i className="text-[color:var(--p-text-faint)]">Empty option</i>}</span>
                {mark && <b className={mark === "✓" ? okText : badText}>{mark}</b>}
              </label>
            );
          })}
        </div>
      )}
      {result && (
        <div className={`mt-2 rounded px-2 py-1.5 text-sm ${result.correct ? "bg-[#2f6b3a]/10" : "bg-[color:var(--p-error-bg,rgba(185,28,28,0.08))]"}`} role="status">
          <b className={result.correct ? okText : badText}>{result.correct ? "Correct" : "Not quite"}</b>
          {!result.correct && q.kind === "short" && result.accepted?.length ? <span className="text-[color:var(--p-text)]"> · Accepted: {result.accepted.filter(Boolean).join(", ")}</span> : null}
          {result.explanation && <p className="mt-1 text-[color:var(--p-text)]">{result.explanation}</p>}
        </div>
      )}
    </fieldset>
  );
}

// ------------------------------------------------------------------ check for understanding

function CheckBlock({ b, ctx }: { b: Extract<Block, { type: "check" }>; ctx: PlayCtx }) {
  const [value, setValue] = useState<Answer | undefined>(undefined);
  const [result, setResult] = useState<QResult | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const check = async () => {
    if (!answered(b.question, value)) return;
    setErr(null);
    if (ctx.mode === "preview") return setResult(gradeLocal(b.question, value));
    setBusy(true);
    const r = await checkAnswer(ctx.moduleId, b.id, value!);
    setBusy(false);
    if (r.error) setErr(r.error); else setResult(r.result);
  };
  return (
    <div className={box}>
      <span className={kicker}>Check your understanding</span>
      <QuestionView q={b.question} value={value} onChange={(v) => { setValue(v); setResult(undefined); }} result={result} disabled={ctx.mode === "off"} />
      {ctx.mode !== "off" && (
        <div className="mt-3 flex items-center gap-2">
          <button type="button" className={ghost} disabled={busy || !answered(b.question, value)} onClick={check}>{busy ? "Checking…" : result ? "Check again" : "Check"}</button>
          <span className="text-xs text-[color:var(--p-text-faint)]">Not graded.</span>
        </div>
      )}
      {err && <p className={`mt-2 text-sm ${badText}`}>{err}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ quiz

function pickLocal(qs: Question[], draw: number | null, shuffle: boolean, prev: string[]): string[] {
  const n = Math.min(qs.length, draw ?? qs.length);
  const ids = qs.map((q) => q.id);
  if (n === ids.length && !shuffle && !prev.length) return ids;
  const scored = ids.map((id) => ({ id, k: (prev.includes(id) ? 1 : 0) + Math.random() * 0.5 }));
  return scored.sort((a, b) => a.k - b.k).slice(0, n).map((x) => x.id);
}

function QuizBlock({ b, ctx }: { b: Extract<Block, { type: "quiz" }>; ctx: PlayCtx }) {
  const st = ctx.states.quiz[b.id];
  const [attempt, setAttempt] = useState<{ id: string | null; ids: string[] } | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [done, setDone] = useState<{ score: number; passed: boolean; results: QResult[] } | null>(null);
  const [lastIds, setLastIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const graded = b.mode === "graded";
  const count = Math.min(b.questions.length, b.draw ?? b.questions.length);
  const byId = new Map(b.questions.map((q) => [q.id, q]));
  const shown = (attempt?.ids ?? []).map((id) => byId.get(id)).filter(Boolean) as Question[];

  const start = async () => {
    setErr(null); setDone(null); setAnswers({});
    if (ctx.mode === "preview") return setAttempt({ id: null, ids: pickLocal(b.questions, b.draw, b.shuffle, lastIds) });
    setBusy(true);
    const r = await quizStart(ctx.moduleId, b.id);
    setBusy(false);
    if (r.error || !r.questionIds) return setErr(r.error ?? "Couldn't start the quiz.");
    setAttempt({ id: r.attemptId!, ids: r.questionIds });
  };

  const submit = async () => {
    if (!attempt) return;
    if (shown.some((q) => !answered(q, answers[q.id]))) return setErr("Answer every question first.");
    setErr(null);
    if (ctx.mode === "preview") {
      const results = shown.map((q) => gradeLocal(q, answers[q.id]));
      const score = Math.round((results.filter((r) => r.correct).length * 10000) / Math.max(1, results.length)) / 100;
      setLastIds(attempt.ids);
      setDone({ score, passed: !graded || score >= b.pass_pct, results });
      return;
    }
    setBusy(true);
    const r = await quizSubmit(attempt.id!, answers);
    setBusy(false);
    if (r.error || !r.results) return setErr(r.error ?? "Couldn't submit.");
    const score = r.score ?? 0;
    setDone({ score, passed: !!r.passed, results: r.results });
    ctx.setQuiz(b.id, { passed: (st?.passed ?? false) || !!r.passed, best: Math.max(st?.best ?? 0, score), tries: (st?.tries ?? 0) + 1 });
    ctx.onStatus(r.status);
  };

  const resultFor = (id: string) => done?.results.find((r) => r.id === id);

  return (
    <div className={box}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className={kicker}>{graded ? "Quiz" : "Practice quiz"}</span>
          <h3 className="font-display text-xl font-bold text-[color:var(--p-text)]">{b.title || "Quiz"}</h3>
          <p className="text-sm text-[color:var(--p-text-muted)]">
            {count} question{count === 1 ? "" : "s"}{graded ? ` · pass with ${b.pass_pct}%` : " · not graded"}
            {b.draw ? " · retries mix in new questions" : ""}
            {graded && b.max_attempts ? ` · up to ${b.max_attempts} tr${b.max_attempts === 1 ? "y" : "ies"}` : ""}
          </p>
        </div>
        {st && (
          <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${st.passed ? "border-[#2f6b3a] text-[#2f6b3a] dark:text-[#7fc78d]" : "border-[color:var(--p-border-strong)] text-[color:var(--p-text-muted)]"}`}>
            {st.passed ? `Passed ✓${st.best !== null ? ` · best ${Math.round(st.best)}%` : ""}` : `Best ${Math.round(st.best ?? 0)}% · ${st.tries} tr${st.tries === 1 ? "y" : "ies"}`}
          </span>
        )}
      </div>

      {!b.questions.length ? (
        <p className="mt-3 text-sm text-[color:var(--p-text-faint)]">This quiz has no questions yet.</p>
      ) : !attempt ? (
        ctx.mode === "off" ? (
          <p className="mt-3 text-sm text-[color:var(--p-text-faint)]">Learners take this quiz here.</p>
        ) : (
          <button type="button" className={`${cta} mt-3`} disabled={busy} onClick={start}>
            {busy ? "Starting…" : st?.tries ? (st.passed ? "Take it again" : "Try again") : "Start quiz"}
          </button>
        )
      ) : (
        <>
          {shown.map((q, i) => (
            <QuestionView key={q.id} q={q} n={i + 1} value={answers[q.id]} result={resultFor(q.id)} disabled={!!done}
              onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />
          ))}
          {done ? (
            <div className={`mt-4 rounded-lg border p-3 ${done.passed ? "border-[#2f6b3a]/50 bg-[#2f6b3a]/10" : "border-[color:var(--p-border-strong)] bg-[color:var(--p-hint-bg)]"}`} role="status">
              <b className="text-[color:var(--p-text)]">
                {Math.round(done.score)}% · {graded ? (done.passed ? "Passed! 🎉" : `You need ${b.pass_pct}% to pass.`) : "Practice done."}
              </b>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={ghost} onClick={start} disabled={busy}>{busy ? "Starting…" : "Try again"}</button>
                <button type="button" className={ghost} onClick={() => { setAttempt(null); setDone(null); }}>Close</button>
              </div>
              {!done.passed && graded && b.draw ? <p className="mt-1 text-xs text-[color:var(--p-text-muted)]">Your next try mixes in questions you haven&apos;t seen.</p> : null}
            </div>
          ) : (
            <button type="button" className={`${cta} mt-4`} disabled={busy} onClick={submit}>{busy ? "Grading…" : "Submit answers"}</button>
          )}
        </>
      )}
      {err && <p className={`mt-2 text-sm ${badText}`}>{err}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ hands-on task

function TaskBlock({ b, ctx }: { b: Extract<Block, { type: "task" }>; ctx: PlayCtx }) {
  const claim = ctx.states.claim[b.id];
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canClaim = ctx.mode !== "off" && (!claim || claim.status === "sent_back");

  const submit = async () => {
    setErr(null);
    if (b.evidence === "required" && !file) return setErr("Add a photo of your work first.");
    if (file && file.size > ctx.uploadMb * 1024 * 1024) return setErr(`That photo is ${fmtSize(file.size)}. The limit is ${ctx.uploadMb} MB.`);
    const preview = file ? URL.createObjectURL(file) : null;
    if (ctx.mode === "preview") {
      ctx.setClaim(b.id, { status: "pending", note: note || null, evidenceUrl: preview, decidedAt: null, decidedBy: null, decisionNote: null });
      return;
    }
    setBusy(true);
    let path: string | null = null;
    if (file && b.evidence !== "none") {
      const safe = file.name.replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-100) || "photo";
      path = `evidence/${ctx.moduleId}/${ctx.meId}/${crypto.randomUUID()}-${safe}`;
      const { error } = await createClient().storage.from("training").upload(path, file, { contentType: file.type || "image/jpeg" });
      if (error) { setBusy(false); return setErr(error.message); }
    }
    const r = await claimTask(ctx.moduleId, b.id, note, path);
    setBusy(false);
    if (r.error) return setErr(r.error);
    ctx.setClaim(b.id, { status: "pending", note: note || null, evidenceUrl: preview, decidedAt: null, decidedBy: null, decisionNote: null });
    setNote(""); setFile(null);
    ctx.onStatus(r.status);
  };

  return (
    <div className={box}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className={kicker}>🛠 Hands-on task</span>
          <h3 className="font-display text-xl font-bold text-[color:var(--p-text)]">{b.title || "Show a mentor"}</h3>
        </div>
        {claim && (
          <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${claim.status === "approved" ? "border-[#2f6b3a] text-[#2f6b3a] dark:text-[#7fc78d]" : claim.status === "pending" ? "border-[#b45309] text-[#b45309]" : "border-[color:var(--p-error-text)] text-[color:var(--p-error-text)]"}`}>
            {claim.status === "approved" ? "Signed off ✓" : claim.status === "pending" ? "Waiting for sign-off" : "Sent back"}
          </span>
        )}
      </div>
      <RichText doc={b.instructions} className="mt-2" />

      {claim?.status === "approved" && (
        <p className="mt-3 text-sm text-[color:var(--p-text-muted)]">
          Signed off{claim.decidedBy ? ` by ${claim.decidedBy}` : ""}{claim.decidedAt ? ` on ${shortDate(claim.decidedAt)}` : ""}.
          {claim.decisionNote ? ` “${claim.decisionNote}”` : ""}
        </p>
      )}
      {claim?.status === "pending" && (
        <p className="mt-3 text-sm text-[color:var(--p-text-muted)]">A mentor will check your work. You can keep going with the rest of the module.</p>
      )}
      {claim?.status === "sent_back" && claim.decisionNote && (
        <p className="mt-3 rounded bg-[color:var(--p-hint-bg)] px-3 py-2 text-sm text-[color:var(--p-text)]">
          <b>{claim.decidedBy ?? "A mentor"} says:</b> {claim.decisionNote}
        </p>
      )}
      {claim?.evidenceUrl && claim.status !== "sent_back" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={claim.evidenceUrl} alt="Your photo" className="mt-3 max-h-48 rounded border border-[color:var(--p-border)]" />
      )}

      {canClaim && (
        <div className="mt-4 grid gap-2 border-t border-[color:var(--p-border)] pt-3">
          <textarea className={field} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
            placeholder="Anything the mentor should know? (optional)" aria-label="Note for the mentor" />
          {b.evidence !== "none" && (
            <label className="text-sm text-[color:var(--p-text-muted)]">
              Photo of your work {b.evidence === "required" ? <b className={badText}>(required)</b> : "(optional)"}
              <input type="file" accept="image/*" capture="environment" className="mt-1 block text-sm"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          )}
          <div>
            <button type="button" className={cta} disabled={busy} onClick={submit}>
              {busy ? "Sending…" : claim?.status === "sent_back" ? "Ask for sign-off again" : "I did this: ask for sign-off"}
            </button>
          </div>
        </div>
      )}
      {ctx.mode === "off" && !claim && <p className="mt-3 text-sm text-[color:var(--p-text-faint)]">Learners ask a mentor to sign this off here.</p>}
      {err && <p className={`mt-2 text-sm ${badText}`}>{err}</p>}
    </div>
  );
}

const FALLBACK: PlayCtx = {
  mode: "off", moduleId: "", meId: "", uploadMb: 10, states: { quiz: {}, claim: {} },
  setQuiz: () => {}, setClaim: () => {}, onStatus: () => {},
};

export default function Interactive({ b }: { b: Block }) {
  const ctx = useContext(Ctx) ?? FALLBACK;
  if (b.type === "quiz") return <QuizBlock key={`${b.id}-${ctx.mode}`} b={b} ctx={ctx} />;
  if (b.type === "check") return <CheckBlock b={b} ctx={ctx} />;
  if (b.type === "task") return <TaskBlock b={b} ctx={ctx} />;
  return null;
}

