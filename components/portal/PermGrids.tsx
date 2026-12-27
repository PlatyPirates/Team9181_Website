"use client";
// Every app's permission grid. Each app's own PermGrids.tsx wires it to that app's columns and save actions,
// and the Settings app shows the same grids.
import { useMemo, useState, useTransition } from "react";
import { inputBase, muted, faint } from "@/app/portal/sponsors/_components/ui";

export interface PermDef { key: string; label: string; description: string; grp: string }

export type SaveRole = (roleKey: string, perm: string, on: boolean) => Promise<{ error?: string }>;
export type SavePerson = (userId: string, perm: string, value: "role" | "on" | "off", expiresOn?: string | null) => Promise<{ error?: string }>;

const GROUP_LABEL: Record<string, string> = { seeing: "Seeing", working: "Working", running: "Running the app" };

export function RoleGrid({ perms, defaults, roles, save }: {
  perms: PermDef[]; defaults: { role_key: string; perm: string }[]; roles: readonly { key: string; label: string }[]; save: SaveRole;
}) {
  const fresh = () => new Set(defaults.map((d) => `${d.role_key}:${d.perm}`));
  const [set, setSet] = useState(fresh);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  // Follow a change made somewhere else (the app's own page or Settings), but not while a click here is still saving.
  const [last, setLast] = useState(defaults);
  if (!pending && defaults !== last) { setLast(defaults); setSet(fresh()); }
  const toggle = (role: string, perm: string) => {
    const k = `${role}:${perm}`;
    const on = !set.has(k);
    const next = new Set(set);
    if (on) next.add(k); else next.delete(k);
    setSet(next);
    start(async () => {
      const r = await save(role, perm, on);
      if (r.error) {
        setSet((s) => { const b = new Set(s); if (on) b.delete(k); else b.add(k); return b; });
        setMsg({ text: r.error, bad: true });
      } else setMsg({ text: "✓ Saved. Takes effect right away for everyone with that role." });
    });
  };
  return (
    <div>
      <div className="portal-surface overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        <table className="w-full min-w-[940px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-[color:var(--p-border-strong)]">
              <th className="sticky left-0 z-10 bg-[color:var(--p-surface)] px-3 py-2 text-left sm:min-w-[230px] font-mono text-[0.62rem] uppercase tracking-[0.1em] text-[color:var(--p-accent)]">Permission</th>
              {roles.map((r) => (
                <th key={r.key} className="px-1 py-2 align-bottom">
                  <span className="block w-[86px] text-center font-mono text-[0.6rem] uppercase leading-tight tracking-[0.06em] text-[color:var(--p-accent)]">{r.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {perms.map((p, i) => {
              const header = i === 0 || perms[i - 1]!.grp !== p.grp;
              return [
                header ? (
                  <tr key={`g-${p.grp}`} className="bg-[color:var(--p-hint-bg)]">
                    <td colSpan={roles.length + 1} className="px-3 py-1 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">{GROUP_LABEL[p.grp]}</td>
                  </tr>
                ) : null,
                <tr key={p.key} className="border-b border-[color:var(--p-border)]">
                  <td className="sticky left-0 z-10 bg-[color:var(--p-surface)] px-3 py-2">
                    <b className="block">{p.label}</b>
                    <span className={`text-xs ${muted}`}>{p.description}</span>
                  </td>
                  {roles.map((r) => (
                    <td key={r.key} className="px-1 py-2 text-center">
                      {r.key === "team_admin" ? (
                        <span className={`text-xs ${faint}`} title="Team Admins always have everything">✓</span>
                      ) : (
                        <input type="checkbox" className="size-4 accent-[color:var(--p-cta-bg)]" checked={set.has(`${r.key}:${p.key}`)}
                          onChange={() => toggle(r.key, p.key)} aria-label={`${p.label} for ${r.label}`} />
                      )}
                    </td>
                  ))}
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
      {msg && <p className={`mt-2 text-sm ${msg.bad ? "text-[color:var(--p-error-text)]" : muted}`} role="status">{msg.text}</p>}
    </div>
  );
}

export interface PersonRow { id: string; name: string; roleLabel: string; roleKey: string; /** A second set of defaults on top of the role: Competition's Drive Team badge. */ extraKey?: string; pending: boolean }
export interface OverrideRow { user_id: string; perm: string; allow: boolean; expires_on: string | null; note: string | null }

export function PeopleGrid({ people, perms, defaults, overrides, save }: {
  people: PersonRow[]; perms: PermDef[]; defaults: { role_key: string; perm: string }[]; overrides: OverrideRow[]; save: SavePerson;
}) {
  const roleHas = useMemo(() => new Set(defaults.map((d) => `${d.role_key}:${d.perm}`)), [defaults]);
  const fresh = () => new Map(overrides.map((o) => [`${o.user_id}:${o.perm}`, o]));
  const [ov, setOv] = useState(fresh);
  const [q, setQ] = useState("");
  const [onlyOverrides, setOnlyOverrides] = useState(false);
  const [expires, setExpires] = useState("");
  const [status, setStatus] = useState<{ id: string; text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [last, setLast] = useState(overrides);
  if (!pending && overrides !== last) { setLast(overrides); setOv(fresh()); }

  const shown = people.filter((p) => {
    const t = q.trim().toLowerCase();
    if (t && !p.name.toLowerCase().includes(t) && !p.roleLabel.toLowerCase().includes(t)) return false;
    if (onlyOverrides && !perms.some((x) => ov.has(`${p.id}:${x.key}`))) return false;
    return true;
  });

  const change = (p: PersonRow, perm: string, value: "role" | "on" | "off") => {
    const k = `${p.id}:${perm}`;
    const before = ov.get(k);
    const next = new Map(ov);
    if (value === "role") next.delete(k);
    else next.set(k, { user_id: p.id, perm, allow: value === "on", expires_on: expires || null, note: null });
    setOv(next);
    start(async () => {
      const r = await save(p.id, perm, value, expires || null);
      if (r.error) {
        setOv((m) => { const b = new Map(m); if (before) b.set(k, before); else b.delete(k); return b; });
        setStatus({ id: p.id, text: r.error, bad: true });
      } else setStatus({ id: p.id, text: "✓ Saved" });
    });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <input className={`${inputBase} max-w-xs flex-1`} placeholder="Find a person or role" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a person" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyOverrides} onChange={(e) => setOnlyOverrides(e.target.checked)} /> Only people with overrides</label>
        <label className="flex items-center gap-2 text-sm">
          New overrides end on
          <input type="date" className={inputBase} value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="Override end date" />
        </label>
      </div>
      <div className="portal-surface mt-3 overflow-x-auto rounded-xl border border-[color:var(--p-border)] bg-[color:var(--p-surface)]">
        <table className="w-full min-w-[1100px] border-collapse text-sm">
          <thead className="sticky top-0 bg-[color:var(--p-surface)]">
            <tr className="border-b border-[color:var(--p-border-strong)]">
              <th className="sticky left-0 z-10 min-w-[190px] bg-[color:var(--p-surface)] px-3 py-2 text-left font-mono text-[0.62rem] uppercase tracking-[0.12em] text-[color:var(--p-accent)]">Person</th>
              {perms.map((p) => (
                <th key={p.key} className="px-1 py-2 align-bottom" title={p.description}>
                  <span className="block w-[74px] text-center font-mono text-[0.58rem] uppercase leading-tight tracking-[0.06em] text-[color:var(--p-accent)]">{p.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[color:var(--p-border)]">
            {shown.map((p) => (
              <tr key={p.id}>
                <td className="sticky left-0 z-10 bg-[color:var(--p-surface)] px-3 py-2">
                  <div className="font-semibold">{p.name}</div>
                  <div className={`font-mono text-[0.62rem] uppercase tracking-[0.1em] ${muted}`}>{p.roleLabel}{p.pending ? " · pending" : ""}</div>
                  {status?.id === p.id && <div className={`text-xs ${status.bad ? "text-[color:var(--p-error-text)]" : muted}`} role="status">{status.text}</div>}
                </td>
                {perms.map((x) => {
                  const o = ov.get(`${p.id}:${x.key}`);
                  const inherited = p.roleKey === "team_admin" || roleHas.has(`${p.roleKey}:${x.key}`) || (!!p.extraKey && roleHas.has(`${p.extraKey}:${x.key}`));
                  const value = o ? (o.allow ? "on" : "off") : "role";
                  const effective = p.roleKey === "team_admin" ? true : o ? o.allow : inherited;
                  return (
                    <td key={x.key} className={`px-1 py-1.5 text-center ${o ? "bg-[color:var(--p-hint-bg)]" : ""}`}>
                      <select
                        aria-label={`${x.label} for ${p.name}`}
                        value={value}
                        disabled={p.roleKey === "team_admin"}
                        onChange={(e) => change(p, x.key, e.target.value as "role" | "on" | "off")}
                        className={`w-[70px] rounded border px-0.5 py-0.5 text-[0.7rem] ${effective ? "border-[#2f6b3a] text-[#2f6b3a] [[data-portal-theme=dark]_&]:text-[#7fc48c]" : "border-[color:var(--p-border)] text-[color:var(--p-text-faint)]"} bg-[color:var(--p-input-bg)]`}
                        title={o?.expires_on ? `Until ${o.expires_on}` : x.description}
                      >
                        <option value="role">Role ({inherited ? "on" : "off"})</option>
                        <option value="on">On</option>
                        <option value="off">Off</option>
                      </select>
                      {o?.expires_on && <span className={`block text-[0.58rem] ${faint}`}>until {o.expires_on.slice(5)}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`mt-2 text-xs ${muted}`}>Green means the person has it. &ldquo;Role&rdquo; follows the role defaults above, so a role change updates it. A shaded cell is a personal override. Team Admins always have everything.</p>
    </div>
  );
}
