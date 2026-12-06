"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { deleteGuardian, requestParentLink, saveGuardian, withdrawParentLink, type SaveState } from "@/app/portal/profile/actions";
import { AvatarSvg } from "./Avatar";
import { LockIcon, NeededBadge } from "./SectionCard";
import { btnCta, btnGhost, btnSmall, card, errorBox, inputCls, labelCls, muted } from "./styles";
import type { AvatarConfig } from "@/lib/profile";

export interface ParentItem {
  id: string;
  username: string;
  name: string;
  avatar: AvatarConfig | null;
  photoUrl: string | null;
  phone: string | null;
  email: string | null;
  employer: string | null;
}

export interface GuardianItem {
  id: string;
  name: string;
  relationship: string | null;
  email: string | null;
  phone: string | null;
  employer: string | null;
}

interface Props {
  subjectId: string;
  parents: ParentItem[];
  guardians: GuardianItem[];
  canEdit: boolean;
  showContact: boolean;
  showEmployer: boolean;
  note: string;
  tag?: string | null;
  missing: boolean;
  /** Part of the "finish your profile" walk-through. */
  guided?: { step: number; total: number } | null;
  /** The student's own pending requests to link a parent account (null when not your own profile). */
  linkRequests?: { id: string; parent_name: string; created_at: string }[] | null;
}

export default function GuardiansCard({ subjectId, parents, guardians, canEdit, showContact, showEmployer, note, tag, missing, guided, linkRequests }: Props) {
  const [linking, setLinking] = useState(false);
  const incomplete = (g: GuardianItem) => !g.relationship?.trim() || !g.phone?.trim();
  // Walk-through: open the first guardian that's missing details, or else the "add" form.
  const fixFirst = guided && canEdit ? guardians.find(incomplete)?.id ?? null : null;
  const [adding, setAdding] = useState(!!guided && canEdit && !fixFirst);
  const ref = useRef<HTMLElement>(null);
  const guidedStep = guided?.step ?? 0;
  useEffect(() => {
    if (!guidedStep || !ref.current) return;
    if (guidedStep > 1) ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
    const inputs = Array.from(ref.current.querySelectorAll<HTMLInputElement>("form input[required]"));
    (inputs.find((i) => !i.value.trim()) ?? inputs[0])?.focus({ preventScroll: true });
  }, [guidedStep]);
  return (
    <section
      id={guided ? "guardians-step" : "guardians"}
      ref={ref}
      className={`${card} scroll-mt-24 p-5 ${guided ? "border-2 border-[color:var(--p-accent)] relative z-10 shadow-[0_0_0_4px_var(--p-accent),0_18px_40px_rgba(0,0,0,0.35)]" : ""}`}
    >
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          {guided ? (
            <p className="mb-1 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-[color:var(--p-accent)]">
              Next up · step {guided.step} of {guided.total}
            </p>
          ) : null}
          <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Parents and guardians</h2>
          <p className={`mt-0.5 flex items-start gap-1 text-xs ${muted}`}>
            <LockIcon /> {note}
          </p>
          {tag ? (
            <p className="mt-1.5 inline-block rounded-full bg-[color:var(--p-hint-bg)] px-2 py-0.5 text-[0.7rem] text-[color:var(--p-text-muted)]">{tag}</p>
          ) : null}
        </div>
      </header>

      {missing || (parents.length === 0 && guardians.length === 0) ? (
        <p className={`flex flex-wrap items-center gap-2 text-sm ${missing ? "font-semibold text-[color:var(--p-text)]" : muted}`}>
          {missing ? (
            <>
              <NeededBadge />
              {guardians.length
                ? "Each guardian needs a relationship and phone number. Fill in what's missing below."
                : "Add at least one parent or guardian, with their relationship and phone number."}
            </>
          ) : (
            "No parents or guardians listed yet."
          )}
        </p>
      ) : null}

      <ul className="space-y-3">
        {parents.map((p) => (
          <li key={p.id} className="flex items-start gap-3">
            {p.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL
              <img src={p.photoUrl} alt="" width={40} height={40} className="h-10 w-10 rounded-full object-cover" />
            ) : (
              <AvatarSvg seed={p.id} config={p.avatar} size={40} label={`${p.name}'s avatar`} />
            )}
            <div className="text-sm">
              <Link href={`/portal/roster/${p.username}`} className="font-semibold text-[color:var(--p-text)] hover:underline">
                {p.name}
              </Link>
              <span className="ml-2 rounded-full bg-[color:var(--p-chip-bg)] px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-[color:var(--p-chip-text)]">
                Portal account
              </span>
              {showContact ? (
                <div className={muted}>
                  {[p.phone, p.email].filter(Boolean).join(" · ") || "No contact info yet"}
                </div>
              ) : null}
              {showEmployer && p.employer ? <div className={muted}>Works at {p.employer}</div> : null}
            </div>
          </li>
        ))}
        {showContact &&
          guardians.map((g) => (
            <GuardianRow key={g.id} subjectId={subjectId} g={g} canEdit={canEdit} showEmployer={showEmployer} startEditing={g.id === fixFirst} />
          ))}
      </ul>

      {linkRequests?.length ? (
        <ul className="mt-4 space-y-1.5 text-sm">
          {linkRequests.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 rounded bg-[color:var(--p-hint-bg)] px-3 py-2">
              <span>
                Waiting for a Lead to link <strong>{r.parent_name}</strong>&apos;s portal account
              </span>
              <form action={withdrawParentLink}>
                <input type="hidden" name="id" value={r.id} />
                <button className="text-xs text-[color:var(--p-text-faint)] underline hover:text-[color:var(--p-error-text)]">Cancel</button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}

      {canEdit && guardians.length < 2 ? (
        adding ? (
          <GuardianForm subjectId={subjectId} onDone={() => setAdding(false)} guided={!!guided} />
        ) : (
          <button type="button" className={`${btnSmall} mt-4`} onClick={() => setAdding(true)}>
            {parents.length + guardians.length ? "Add another parent or guardian" : "Add a parent or guardian"}
          </button>
        )
      ) : null}

      {linkRequests ? (
        linking ? (
          <LinkParentForm onDone={() => setLinking(false)} />
        ) : (
          <button type="button" className={`${btnSmall} mt-4 ml-2`} onClick={() => setLinking(true)}>
            My parent has a portal account
          </button>
        )
      ) : null}

      {canEdit ? (
        <p className={`mt-3 text-xs ${muted}`}>
          {guided ? "Add at least one parent or guardian to continue. " : ""}
          {linkRequests
            ? "If your parent has their own portal account, choose “My parent has a portal account” and a Lead will link it. Until then, add them here too so the team can reach them."
            : "Parents with their own portal account show up here once a Lead links them."}
        </p>
      ) : null}
    </section>
  );
}

function GuardianRow({
  subjectId,
  g,
  canEdit,
  showEmployer,
  startEditing = false,
}: {
  subjectId: string;
  g: GuardianItem;
  canEdit: boolean;
  showEmployer: boolean;
  startEditing?: boolean;
}) {
  const [editing, setEditing] = useState(startEditing);
  if (editing) return <li><GuardianForm subjectId={subjectId} g={g} onDone={() => setEditing(false)} /></li>;
  return (
    <li className="flex items-start justify-between gap-3 text-sm">
      <div>
        <div className="font-semibold text-[color:var(--p-text)]">
          {g.name}
          {g.relationship ? <span className={`font-normal ${muted}`}> · {g.relationship}</span> : null}
        </div>
        <div className={muted}>{[g.phone, g.email].filter(Boolean).join(" · ")}</div>
        {!g.relationship?.trim() || !g.phone?.trim() ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-[color:var(--p-text)]">
            <NeededBadge small />
            {[!g.relationship?.trim() && "relationship", !g.phone?.trim() && "phone number"].filter(Boolean).join(" and ")}
          </div>
        ) : null}
        {showEmployer && g.employer ? <div className={muted}>Works at {g.employer}</div> : null}
      </div>
      {canEdit ? (
        <div className="flex shrink-0 gap-2">
          <button type="button" className={btnSmall} onClick={() => setEditing(true)}>
            Edit
          </button>
          <form action={deleteGuardian.bind(null, subjectId)}>
            <input type="hidden" name="id" value={g.id} />
            <button className="text-xs text-[color:var(--p-text-faint)] underline hover:text-[color:var(--p-error-text)]">Remove</button>
          </form>
        </div>
      ) : null}
    </li>
  );
}

function GuardianForm({ subjectId, g, onDone, guided = false }: { subjectId: string; g?: GuardianItem; onDone: () => void; guided?: boolean }) {
  const [state, action, pending] = useKeptActionState<SaveState, FormData>(saveGuardian.bind(null, subjectId), {});
  useEffect(() => {
    if (state.ok) onDone();
  }, [state.ok, state.savedAt, onDone]);
  const input = (name: keyof GuardianItem, label: string, type = "text", required = false) => (
    <label className="block">
      <span className={labelCls}>
        {label}
        {required ? <span className="text-[color:var(--p-error-text)]"> *</span> : null}
      </span>
      <input name={name} type={type} defaultValue={(g?.[name] as string) ?? ""} required={required} className={inputCls} />
    </label>
  );
  return (
    <form onSubmit={action} className="mt-4 space-y-3 rounded border border-dashed border-[color:var(--p-border-strong)] p-4">
      {g ? <input type="hidden" name="id" value={g.id} /> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {input("name", "Name", "text", true)}
        {input("relationship", "Relationship", "text", true)}
        {input("email", "Email", "email")}
        {input("phone", "Phone", "tel", true)}
        {input("employer", "Employer")}
      </div>
      {state.error ? <p className={errorBox}>{state.error}</p> : null}
      <div className="flex gap-2">
        <button className={btnCta} disabled={pending}>{pending ? "Saving…" : guided ? "Save and continue →" : "Save"}</button>
        {!guided ? <button type="button" className={btnGhost} onClick={onDone} disabled={pending}>Cancel</button> : null}
      </div>
    </form>
  );
}

function LinkParentForm({ onDone }: { onDone: () => void }) {
  const [state, action, pending] = useKeptActionState<SaveState, FormData>(requestParentLink, {});
  useEffect(() => {
    if (state.ok) onDone();
  }, [state.ok, state.savedAt, onDone]);
  return (
    <form onSubmit={action} className="mt-4 space-y-3 rounded border border-dashed border-[color:var(--p-border-strong)] p-4">
      <p className={`text-sm ${muted}`}>
        Tell us who your parent is. A Lead will find their portal account and link it to yours.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelCls}>
            Parent&apos;s full name<span className="text-[color:var(--p-error-text)]"> *</span>
          </span>
          <input name="parent_name" required minLength={2} maxLength={120} className={inputCls} />
        </label>
        <label className="block">
          <span className={labelCls}>Email they use for the portal</span>
          <input name="parent_email" type="email" maxLength={160} className={inputCls} pattern="[^\s@]+@[^\s@]+\.[^\s@]+" />
        </label>
      </div>
      {state.error ? <p className={errorBox}>{state.error}</p> : null}
      <div className="flex gap-2">
        <button className={btnCta} disabled={pending}>{pending ? "Sending…" : "Ask a Lead to link us"}</button>
        <button type="button" className={btnGhost} onClick={onDone} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}
