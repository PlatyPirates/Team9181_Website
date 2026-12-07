"use client";
import { useState } from "react";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { COHORTS } from "@/lib/training";
import { createAssignment } from "../actions";
import { Field, inputCls } from "../_components/ui";

type Person = { id: string; name: string; role: string; subteams: string[] };

export default function AssignForm({ modules, tracks, people, subteams, defaultTarget, limitTo }: {
  modules: { id: string; title: string }[]; tracks: { id: string; title: string }[];
  people: Person[]; subteams: string[]; defaultTarget: string;
  /** Captains / Sub-Team Leads: only these subteams (and people on them). */
  limitTo: string[] | null;
}) {
  const [kind, setKind] = useState("subteam");
  const teams = limitTo ? subteams.filter((s) => limitTo.includes(s)) : subteams;
  const folks = limitTo ? people.filter((p) => p.subteams.some((s) => limitTo.includes(s))) : people;
  const kinds = limitTo
    ? [{ v: "subteam", l: "My subteam" }, { v: "member", l: "One person" }]
    : [{ v: "subteam", l: "A subteam" }, { v: "member", l: "One person" }, { v: "cohort", l: "A group" }, { v: "everyone", l: "Everyone" }];
  return (
    <ActionForm action={createAssignment} submitLabel="Assign" className="mt-3 grid gap-3 sm:grid-cols-2">
      <Field label="Module or track">
        <select name="target" required defaultValue={defaultTarget} className={inputCls}>
          <option value="" disabled>Pick one</option>
          {tracks.length > 0 && <optgroup label="Tracks">{tracks.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.title}</option>)}</optgroup>}
          <optgroup label="Modules">{modules.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.title}</option>)}</optgroup>
        </select>
      </Field>
      <Field label="Who">
        <select name="audience" value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
          {kinds.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}
        </select>
      </Field>
      {kind === "subteam" && (
        <Field label="Subteam">
          <select name="subteam" required className={inputCls} defaultValue={teams.length === 1 ? teams[0] : ""}>
            <option value="" disabled>Pick one</option>
            {teams.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      )}
      {kind === "member" && (
        <Field label="Person">
          <select name="member" required className={inputCls} defaultValue="">
            <option value="" disabled>Pick someone</option>
            {folks.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role === "mentor" ? " (mentor)" : p.subteams.length ? ` · ${p.subteams.join(", ")}` : ""}</option>)}
          </select>
        </Field>
      )}
      {kind === "cohort" && (
        <Field label="Group">
          <select name="cohort" required className={inputCls} defaultValue="all_students">
            {COHORTS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Field>
      )}
      {kind === "everyone" && <p className="self-end text-sm text-[color:var(--p-text-muted)]">Every active student and mentor.</p>}
      <Field label="Due (optional)"><input type="date" name="due_on" className={inputCls} /></Field>
      <Field label="Priority">
        <select name="priority" defaultValue="required" className={inputCls}>
          <option value="required">Required</option>
          <option value="recommended">Recommended</option>
        </select>
      </Field>
      <div className="sm:col-span-2">
        <Field label="Note (optional)"><input name="note" maxLength={500} placeholder="e.g. Before your first shop night" className={inputCls} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-[color:var(--p-text)] sm:col-span-2">
        <input type="checkbox" name="notify" value="on" defaultChecked />
        Send them an alert now
      </label>
      <p className="text-xs text-[color:var(--p-text-faint)] sm:col-span-2">People who join the group later get it too, with at least two weeks before it&apos;s due.</p>
    </ActionForm>
  );
}
