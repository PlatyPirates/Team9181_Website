"use client";
import { useState } from "react";
import { useKeptActionState } from "@/lib/use-kept-action-state";
import { saveDriveDefaults, saveSettings, saveType, type ActionState } from "../../actions";
import type { EvtSettings } from "@/lib/events-server";
import { PATTERN_TOKENS, folderSegments, type EvtType } from "@/lib/events";
import { FolderPicker } from "../../_components/FolderPicker";
import { SavedNote } from "../../_components/forms";
import { Field, btnCta, btnGhost, inputCls, muted, panel } from "../../_components/ui";

export function SettingsForm({ s }: { s: EvtSettings }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveSettings, {});
  return (
    <form onSubmit={submit} className={`${panel} space-y-4`}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Waitlist cut-off (hours before)" hint="Closer than this, a dropped spot goes to the organizer to fill instead of the next person automatically.">
          <input type="number" name="waitlist_cutoff_hours" min={0} max={168} defaultValue={s.waitlist_cutoff_hours} className={inputCls} />
        </Field>
        <Field label="Short-shift alert (days before)" hint="Organizers hear when a shift is under its minimum this close to the event.">
          <input type="number" name="short_shift_days" min={0} max={30} defaultValue={s.short_shift_days} className={inputCls} />
        </Field>
        <Field label="Wrap-up nudge (days after)" hint="Reminds organizers who haven't marked the crew list Done.">
          <input type="number" name="wrapup_reminder_days" min={0} max={30} defaultValue={s.wrapup_reminder_days} className={inputCls} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Check-in screen starts with">
          <select name="checkin_default" defaultValue={s.checkin_default} className={inputCls}>
            <option value="list">The tap list (organizer checks people in)</option>
            <option value="qr">The QR code showing too</option>
          </select>
        </Field>
        <Field label="Who sees no-shows">
          <select name="noshow_visibility" defaultValue={s.noshow_visibility} className={inputCls}>
            <option value="staff">Organizers, mentors and Leads only</option>
            <option value="everyone">Everyone on the team</option>
          </select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="pitch_alerts" defaultChecked={s.pitch_alerts} /> Alert approvers when someone pitches an event</label>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save settings"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}

export function TypeForm({ t, categories, connected }: { t?: EvtType; categories: { id: string; name: string }[]; connected: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveType, {});
  const [open, setOpen] = useState(false);
  if (!t && !open) return <button type="button" className={btnGhost} onClick={() => setOpen(true)}>+ Add an event type</button>;
  return (
    <form onSubmit={submit} className={`${panel} space-y-3`}>
      {!t && <input type="hidden" name="new" value="1" />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_0.6fr_1.2fr_1.4fr_0.6fr]">
        <Field label="Name"><input name="name" required maxLength={40} defaultValue={t?.name} className={inputCls} /></Field>
        <Field label="Short key">
          {t ? <><input type="hidden" name="key" value={t.key} /><span className={`block py-2 font-mono text-sm ${muted}`}>{t.key}</span></>
            : <input name="key" required pattern="[a-z][a-z0-9_]{1,30}" className={inputCls} placeholder="fundraiser" />}
        </Field>
        <Field label="Color"><input type="color" name="color" defaultValue={t?.color ?? "#c2410c"} className="h-10 w-full rounded border border-[color:var(--p-border)]" /></Field>
        <Field label="Counts as">
          <select name="hour_type" defaultValue={t?.hour_type ?? ""} className={inputCls}>
            <option value="">No hours</option>
            <option value="service">Service hours</option>
            <option value="outreach">Outreach hours</option>
            <option value="competition">Competition hours</option>
          </select>
        </Field>
        <Field label="Calendar category">
          <select name="category_id" defaultValue={t?.category_id ?? ""} className={inputCls}>
            <option value="">None</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Order"><input type="number" name="sort" defaultValue={t?.sort ?? 100} className={inputCls} /></Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Upload folder for this type" hint="Leave empty to use the team default above.">
          <FolderField idName="drive_folder_id" pathName="drive_folder_path" id={t?.drive_folder_id ?? null} path={t?.drive_folder_path ?? null} emptyLabel="Team default" disabled={!connected} />
        </Field>
        <Field label="Subfolders" hint="Empty = the team default pattern.">
          <input name="folder_pattern" maxLength={200} defaultValue={t?.folder_pattern ?? ""} className={inputCls} placeholder="{season} Season/{title}" />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="reflection_required" defaultChecked={t?.reflection_required} /> Ask for reflections by default</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="archived" defaultChecked={t?.archived} /> Archived (hidden for new events)</label>
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}

/** A folder field: shows the picked path, "Change" opens the Drive browser. Hidden inputs carry id + path. */
function FolderField({ idName, pathName, id: id0, path: path0, emptyLabel, disabled }: {
  idName: string; pathName: string; id: string | null; path: string | null; emptyLabel: string; disabled?: boolean;
}) {
  const [id, setId] = useState(id0 ?? "");
  const [path, setPath] = useState(path0 ?? "");
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <input type="hidden" name={idName} value={id} />
      <input type="hidden" name={pathName} value={path} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={id ? "font-semibold" : muted}>📁 {id ? path || "(picked folder)" : emptyLabel}</span>
        {!disabled && <button type="button" className="underline" onClick={() => setOpen(!open)}>{open ? "Close" : id ? "Change" : "Pick a folder"}</button>}
        {id && !disabled && <button type="button" className="underline" onClick={() => { setId(""); setPath(""); }}>Clear</button>}
      </div>
      {open && <FolderPicker onCancel={() => setOpen(false)} onPick={(i, p) => { setId(i); setPath(p); setOpen(false); }} />}
    </div>
  );
}

const SAMPLE = { title: "Mock Kick-Off", starts_at: "2026-11-14T15:00:00Z" };

export function DriveDefaultsForm({ id, path, pattern: p0, connected }: { id: string | null; path: string | null; pattern: string; connected: boolean }) {
  const [state, submit, pending] = useKeptActionState<ActionState>(saveDriveDefaults, {});
  const [pattern, setPattern] = useState(p0);
  return (
    <form onSubmit={submit} className={`${panel} space-y-3`}>
      <Field label="Uploads go under">
        <FolderField idName="base_folder_id" pathName="base_folder_path" id={id} path={path} emptyLabel="No folder picked yet" disabled={!connected} />
      </Field>
      <Field label="Then into subfolders" hint={`Use / between folders. Fills in: ${PATTERN_TOKENS}. {season} is the FRC season (fall preseason counts toward next year). Folders that already exist are reused.`}>
        <input name="folder_pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} maxLength={200} className={inputCls} />
      </Field>
      <p className={`text-sm ${muted}`}>Example: a Nov 14, 2026 &ldquo;Mock Kick-Off&rdquo; goes to <b>{[path || "(folder)", ...folderSegments(pattern, SAMPLE)].join(" / ")}</b></p>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className={btnCta}>{pending ? "Saving…" : "Save"}</button>
        <SavedNote state={state} />
      </div>
    </form>
  );
}
