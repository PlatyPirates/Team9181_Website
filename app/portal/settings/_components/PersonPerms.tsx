"use client";
// Everything one person can do, app by app. Each change is saved by the app it belongs to.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { box } from "@/components/portal/look";
import { appInfo, type PermApp } from "@/lib/settings";
import { setPermission } from "@/app/portal/calendar/admin/actions";
import { setOverride as sponsors } from "@/app/portal/sponsors/admin/actions";
import { setOverride as inventory } from "@/app/portal/inventory/admin/actions";
import { setOverride as attendance } from "@/app/portal/attendance/admin/actions";
import { setOverride as events } from "@/app/portal/events/actions";
import { setOverride as scouting } from "@/app/portal/scouting/access/actions";
import { setOverride as documentation } from "@/app/portal/documentation/actions";
import { setOverride as training } from "@/app/portal/training/admin/actions";
import { setOverride as tasks } from "@/app/portal/tasks/actions";
import { setOverride as checklists } from "@/app/portal/checklists/actions";
import { setOverride as purchases } from "@/app/portal/purchases/admin/actions";
import { setOverride as finances } from "@/app/portal/finances/admin/actions";
import { setOverride as dashboard } from "@/app/portal/dashboard/actions";
import type { SavePerson } from "@/components/portal/PermGrids";
import { AppChip } from "./shell";
import { Mark } from "./bits";

export interface PersonPerm { key: string; label: string; description: string; role: boolean | null; allow: boolean | null; expires_on: string | null }
export type PersonApps = { app: PermApp; perms: PersonPerm[] }[];
type Choice = "role" | "on" | "off";

const SAVE: Record<PermApp, SavePerson> = {
  calendar: (id, perm, v) => setPermission(id, perm, v === "on"),
  sponsors, inventory, attendance, events, scouting, documentation, training, tasks, checklists, purchases, finances, dashboard,
};
const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** Calendar has no role defaults, so nothing there counts as a personal change. */
const personal = (p: PersonPerm) => p.role !== null && p.allow !== null;
const isOn = (p: PersonPerm) => p.allow ?? p.role ?? false;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function PersonPicker({ people, who }: { people: { id: string; name: string; role: string }[]; who?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const groups = Array.from(new Set(people.map((p) => p.role)));
  return (
    <select aria-label="Pick a person" value={who ?? ""} disabled={pending}
      onChange={(e) => { const id = e.target.value; start(() => router.push(`/portal/settings/permissions?view=person&who=${id}`)); }}
      className="w-full min-w-0 rounded-[10px] border border-[color:var(--t-band-line)] bg-[color:var(--p-input-bg)] px-3 py-2 text-sm text-[color:var(--p-text)] sm:w-64">
      <option value="" disabled>Pick a person…</option>
      {groups.map((g) => <optgroup key={g} label={g}>{people.filter((p) => p.role === g).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
    </select>
  );
}

export default function PersonPerms({ person, apps: from }: { person: { id: string; name: string; first: string; about: string; admin: boolean }; apps: PersonApps }) {
  const [apps, setApps] = useState(from);
  const [pending, start] = useTransition();
  const key = JSON.stringify(from);
  const [last, setLast] = useState(key);
  if (!pending && key !== last) { setLast(key); setApps(from); }
  const [only, setOnly] = useState(false);
  const [until, setUntil] = useState("");
  // Apps with personal changes start open, the rest closed.
  const [open, setOpen] = useState(() => new Set(from.filter((a) => a.perms.some(personal)).map((a) => a.app)));
  const [msg, setMsg] = useState<{ app: PermApp; text: string; bad?: boolean } | null>(null);

  const count = (a: PersonApps[number]) => a.perms.filter(personal).length;
  const total = apps.reduce((n, a) => n + count(a), 0);
  const inApps = apps.filter((a) => count(a)).length;
  const shown = only ? apps.filter((a) => count(a)) : apps;

  const put = (app: PermApp, perm: string, next: Pick<PersonPerm, "allow" | "expires_on">) =>
    setApps((all) => all.map((a) => a.app !== app ? a : { ...a, perms: a.perms.map((p) => p.key === perm ? { ...p, ...next } : p) }));
  const change = (app: PermApp, p: PersonPerm, v: Choice) => {
    const before = { allow: p.allow, expires_on: p.expires_on };
    put(app, p.key, v === "role" ? { allow: null, expires_on: null } : { allow: v === "on", expires_on: app === "calendar" ? null : until || null });
    setMsg(null);
    start(async () => {
      let r: { error?: string };
      try { r = await SAVE[app](person.id, p.key, v, until || null); } catch { r = { error: "Couldn't save. Check your connection and try again." }; }
      if (r.error) { put(app, p.key, before); setMsg({ app, text: r.error, bad: true }); } else setMsg({ app, text: "✓ Saved" });
    });
  };
  const summary = (a: PersonApps[number]) => {
    const on = a.perms.filter(isOn).length;
    const mine = a.perms.filter(personal);
    if (person.admin) return a.app === "calendar" ? `${on} of ${a.perms.length} on` : "Everything on";
    if (!mine.length) return a.app === "calendar" ? `Set per person, ${on} of ${a.perms.length} on` : `Role defaults, ${on ? `${on} of ${a.perms.length} on` : "all off"}`;
    const ends = mine.map((p) => p.expires_on).filter(Boolean).sort()[0];
    return `${plural(mine.length, "personal change")}${ends ? `, ${mine.length > 1 ? "first " : ""}ends ${day(ends)}` : ""}`;
  };

  return (
    <>
      <p className="!mb-3 !mt-0 text-sm text-[color:var(--t-muted)]">
        {person.about} · {person.admin ? "Team Admins always have everything" : total ? `${plural(total, "personal change")} in ${plural(inApps, "app")}` : "No personal changes"}
      </p>
      {!person.admin && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[color:var(--p-cta-bg)]" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only personal changes</label>
          <label className="flex flex-wrap items-center gap-2 text-[color:var(--t-muted)]">New changes end on
            <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="rounded-[9px] border border-[color:var(--t-band-line)] bg-[color:var(--p-input-bg)] px-2 py-1 text-[color:var(--p-text)]" />
            {!until && <span>(never)</span>}
          </label>
        </div>
      )}
      <div className={`${box} overflow-hidden`}>
        {shown.map((a) => {
          const isOpen = only || open.has(a.app);
          const locked = person.admin && a.app !== "calendar";
          return (
            <section key={a.app} className="border-b border-[color:var(--t-row-line)] px-[14px] py-3 last:border-0 sm:px-[18px]">
              <div className="flex items-center gap-3">
                <AppChip app={a.app} />
                <div className="min-w-0 flex-1"><b className="mr-2 text-[15px] font-semibold">{appInfo(a.app).title}</b><span className="text-[13px] text-[color:var(--t-muted)]">{summary(a)}</span></div>
                {msg?.app === a.app && <Mark msg={msg} />}
                {!only && (
                  <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} ${appInfo(a.app).title}`} onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(a.app)) n.delete(a.app); else n.add(a.app); return n; })}
                    className="cursor-pointer whitespace-nowrap text-[13px] font-semibold text-[color:var(--p-accent)]">{isOpen ? "Hide ▴" : "Show ▾"}</button>
                )}
              </div>
              {isOpen && (
                <div className="mt-3 flex flex-wrap gap-2 sm:pl-[42px]">
                  {a.perms.filter((p) => !only || personal(p)).map((p) => {
                    const on = locked || isOn(p);
                    const own = personal(p) && !locked;
                    return (
                      <span key={p.key} title={p.description} className={`relative inline-flex max-w-full items-center gap-2 rounded-[10px] border px-3 py-1.5 text-[13px] ${own ? "bg-[color:var(--p-hint-bg)]" : ""} ${
                        on ? "text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : "text-[color:var(--t-muted)]"} ${own && on ? "border-current" : "border-[color:var(--t-band-line)]"} ${locked ? "" : "focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[color:var(--p-accent)]"}`}>
                        <b className="font-semibold">{p.label}</b>
                        <span>{on ? "On" : "Off"}{own ? `, just ${person.first}${p.expires_on ? ` until ${day(p.expires_on)}` : ""}` : ""}{locked ? "" : " ▾"}</span>
                        {!locked && (
                          <select aria-label={`${p.label} in ${appInfo(a.app).title}. ${p.description}`} value={a.app === "calendar" ? (on ? "on" : "off") : p.allow === null ? "role" : p.allow ? "on" : "off"}
                            onChange={(e) => change(a.app, p, e.target.value as Choice)}
                            className="absolute inset-0 w-full cursor-pointer bg-[color:var(--p-surface)] text-[color:var(--p-text)] opacity-0">
                            {a.app !== "calendar" && <option value="role">Same as their role ({p.role ? "on" : "off"})</option>}
                            <option value="on">On{a.app === "calendar" ? "" : `, just ${person.first}`}</option>
                            <option value="off">Off{a.app === "calendar" ? "" : `, just ${person.first}`}</option>
                          </select>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
        {!shown.length && <p className="!m-0 px-[18px] py-4 text-sm text-[color:var(--t-muted)]">{person.first} has no personal changes. Everything follows their role.</p>}
      </div>
    </>
  );
}
