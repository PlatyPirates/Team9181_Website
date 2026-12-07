"use client";
import { useState } from "react";
import ActionForm from "@/app/portal/sponsors/_components/ActionForm";
import { BADGE_ICONS, type BadgeRow } from "@/lib/training";
import { saveBadge } from "../actions";
import { BadgeChip, Field, inputCls } from "../_components/ui";

export default function BadgeForm({ badge }: { badge?: BadgeRow }) {
  const [name, setName] = useState(badge?.name ?? "");
  const [icon, setIcon] = useState(badge?.icon ?? "star");
  const [color, setColor] = useState(badge?.color ?? "#b45309");
  return (
    <ActionForm action={saveBadge} submitLabel={badge ? "Save badge" : "Create badge"} className="grid gap-3 sm:grid-cols-2">
      {badge && <input type="hidden" name="id" value={badge.id} />}
      <Field label="Name"><input name="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Shop Safety" className={inputCls} /></Field>
      <Field label="Valid for (days, blank = never expires)">
        <input name="valid_days" type="number" min={1} max={3650} defaultValue={badge?.valid_days ?? ""} placeholder="e.g. 365 for one season" className={inputCls} />
      </Field>
      <Field label="Icon">
        <select name="icon" value={icon} onChange={(e) => setIcon(e.target.value)} className={inputCls}>
          {BADGE_ICONS.map((b) => <option key={b.value} value={b.value}>{b.emoji} {b.label}</option>)}
        </select>
      </Field>
      <Field label="Color"><input name="color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className={`${inputCls} h-10`} /></Field>
      <div className="sm:col-span-2">
        <Field label="Description (optional)"><input name="description" maxLength={300} defaultValue={badge?.description ?? ""} placeholder="What it means, e.g. Cleared to use the band saw and drill press" className={inputCls} /></Field>
      </div>
      <div className="sm:col-span-2 flex items-center gap-2 text-sm text-[color:var(--p-text-muted)]">
        Preview: <BadgeChip badge={{ name: name || "Badge name", icon, color }} />
      </div>
    </ActionForm>
  );
}
