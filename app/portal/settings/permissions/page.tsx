import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { requireSettings } from "@/lib/settings-server";
import { loadAppPerms, loadCalendarGrid, loadPeople } from "@/lib/settings-perms-server";
import { loadStudentAccess } from "@/lib/app-access";
import { roleLabel } from "@/lib/auth";
import { formatDate, scopeLabel } from "@/lib/profile";
import { PERM_APPS, PERM_HREF, appInfo, has, managedApps, permissionApps, permsHref, type Access, type PermApp } from "@/lib/settings";
import PermissionGrid from "@/app/portal/calendar/admin/permissions/PermissionGrid";
import StudentAccessList from "@/components/portal/StudentAccessList";
import { setStudentAccess as setFin } from "@/app/portal/finances/admin/actions";
import { setStudentAccess as setPur } from "@/app/portal/purchases/admin/actions";
import GrantForm from "@/app/portal/admin/GrantForm";
import { revokeGrant } from "@/app/portal/admin/profile-actions";
import { Seg } from "@/components/portal/look";
import { box, lbl } from "@/components/portal/look-classes";
import SettingsShell, { AppChip } from "../_components/shell";
import NeedsMigration from "../_components/NeedsMigration";
import { AppPeopleGrid, AppRoleGrid } from "../_components/AppGrids";
import PersonPerms, { PersonPicker, type PersonApps, type PersonPerm } from "../_components/PersonPerms";

export const metadata: Metadata = { title: "Permissions · Settings" };

type Query = { app?: string; view?: string; who?: string };
const note = "!mb-3 !mt-0 max-w-3xl text-sm text-[color:var(--t-muted)]";

/** The same hints each app's own page gives. */
const ROLE_NOTE: Partial<Record<PermApp, string>> = {
  sponsors: "Students without View can still open a record they're assigned to. “Business mentor” is a Mentor with area Business.",
  inventory: "Open the app has to be on for anything else to work. Students see and move stock by default; student leaders also edit and approve for their subteam.",
  attendance: "See history is team-wide (every member's sessions and away notes). Hide from leaderboard never applies to students.",
  scouting: "Scout has to be on for anything else to work.",
  documentation: "Open Documentation has to be on for anything else to work. Who sees each Drive folder is set under Folders in Documentation, not here.",
  training: "Write, Publish and See progress apply in a person's own areas. All areas lifts that limit. Mentors without an area can't write until you give them one.",
  tasks: "Open app has to be on for anything else to work.",
  purchases: "Everyone always sees their own requests. Plain Mentors don't approve unless you turn it on here or for one person.",
  finances: "The Finance Lead is the treasurer. Everyone always sees their own fees and requests, and parents see their student's fees, whatever this grid says.",
};

export default async function PermissionsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { access } = await requireSettings("/portal/settings/permissions");
  const q = await searchParams;
  if (!permissionApps(access).length && !access.missing) redirect("/portal/settings");
  const byPerson = q.view === "person" && managedApps(access).length > 0;
  return (
    <SettingsShell access={access} tab="permissions" title="Permissions"
      sub={byPerson ? "Everything one person can do, across the apps you manage. A change here is a personal override in that app."
        : "Who can do what in each app you manage. These are the apps' own permissions, so a change shows in both places."}
      actions={managedApps(access).length > 0 && (
        <Seg label="Permissions view" active={byPerson ? "person" : "app"} items={[
          { key: "app", label: "By app", href: "/portal/settings/permissions" }, { key: "person", label: "By person", href: "/portal/settings/permissions?view=person" }]} />
      )}>
      {access.missing ? <NeedsMigration /> : byPerson ? <ByPerson access={access} who={q.who} /> : <ByApp access={access} q={q} />}
    </SettingsShell>
  );
}

async function ByApp({ access, q }: { access: Access; q: Query }) {
  const apps = permissionApps(access);
  const app = apps.find((k) => k === q.app) ?? apps[0]!;
  const manage = has(access, app, "manage_permissions");
  const students = (app === "finances" || app === "purchases") && (manage || has(access, app, "grant_access"));
  const view = !manage || (students && q.view === "students") ? "students" : q.view === "people" ? "people" : "roles";
  const base = permsHref(app);
  const title = appInfo(app).title;
  return (
    <>
      <nav aria-label="Apps" className="mb-4 flex flex-wrap gap-2">
        {apps.map((k) => (
          <Link key={k} href={permsHref(k)} aria-current={k === app ? "page" : undefined} aria-label={appInfo(k).title}
            className={`flex items-center gap-2 rounded-[10px] border py-1 pl-1 pr-1 text-[13px] font-semibold no-underline sm:pr-3 ${
              k === app ? "border-[color:var(--p-accent)] bg-[color:var(--p-hint-bg)] pr-3 text-[color:var(--p-accent)]!" : "portal-surface border-[color:var(--t-band-line)] bg-[color:var(--p-surface)] text-[color:var(--p-text)]!"}`}>
            <AppChip app={k} size={26} /><span className={k === app ? "" : "max-sm:hidden"}>{appInfo(k).title}</span>
          </Link>
        ))}
      </nav>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        {app !== "calendar" && (
          <Seg label="View" active={view} items={[
            ...(manage ? [{ key: "roles", label: "Role defaults", href: base }, { key: "people", label: "People", href: permsHref(app, "people") }] : []),
            ...(students ? [{ key: "students", label: "Student access", href: permsHref(app, "students") }] : []),
          ]} />
        )}
        <Link href={view === "students" ? `${PERM_HREF[app]}/access` : `${PERM_HREF[app]}${view === "people" ? "?tab=people" : ""}`}
          className="ml-auto text-[13px] font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!">Open in {title} →</Link>
      </div>
      <div key={`${app}:${view}`}>
        {app === "calendar" ? <CalendarGrid /> : view === "students" ? <Students app={app as "finances" | "purchases"} title={title} /> : <Grid app={app} view={view} />}
      </div>
    </>
  );
}

async function CalendarGrid() {
  const [{ members, catalog }, sb] = await Promise.all([loadCalendarGrid(), createClient()]);
  const { data } = await sb.auth.getUser();
  return (
    <>
      <p className={note}>Each box is one person&apos;s access, separate from their role. New members start with their role&apos;s defaults when a Lead approves them. Boxes save as you click.</p>
      <PermissionGrid members={members} catalog={catalog} myId={data.user?.id ?? ""} />
    </>
  );
}

async function Grid({ app, view }: { app: Exclude<PermApp, "calendar">; view: "roles" | "people" }) {
  const { perms, defaults, overrides, people, submitLimited } = await loadAppPerms(app);
  return view === "roles" ? (
    <>
      <p className={note}>{ROLE_NOTE[app]}{submitLimited && " Submitting is limited right now: plain students need Submit turned on for them under People."}</p>
      <AppRoleGrid app={app} perms={perms} defaults={defaults} />
    </>
  ) : <AppPeopleGrid app={app} people={people} perms={perms} defaults={defaults} overrides={overrides} />;
}

async function Students({ app, title }: { app: "finances" | "purchases"; title: string }) {
  const { rows, roleDefaults } = await loadStudentAccess(app === "finances" ? "fin" : "pur");
  return (
    <>
      <p className={note}>
        Students don&apos;t see {title} unless it&apos;s turned on for them here. Mentors, Leads and parents have it already.
        {(roleDefaults.student || roleDefaults.student_leader) && " Access is also on for a whole student role under Role defaults."}
      </p>
      <StudentAccessList appName={title} students={rows} action={app === "finances" ? setFin : setPur} />
    </>
  );
}

async function ByPerson({ access, who }: { access: Access; who?: string }) {
  const people = await loadPeople();
  const p = people.find((x) => x.id === who);
  const ROLE: Record<string, string> = { lead: "Leads", mentor: "Mentors", student: "Students", parent: "Parents" };
  const list = people.map((x) => ({ id: x.id, name: x.full_name || x.username, role: ROLE[x.role] ?? x.role }));
  if (!p) {
    return (
      <div className={`${box} flex flex-wrap items-center justify-between gap-3 px-[18px] py-4`}>
        <span className="text-sm">Pick someone to see everything they can do.</span><PersonPicker people={list} />
      </div>
    );
  }
  const sb = await createClient();
  const [{ data, error }, { data: grants }] = await Promise.all([
    sb.rpc("settings_person", { p_user: p.id }),
    access.lead ? sb.from("profile_access_grants").select("id, scope, subteams, expires_on, granted_at").eq("grantee", p.id).is("revoked_at", null).order("granted_at") : Promise.resolve({ data: null }),
  ]);
  if (error) console.error("[settings] person failed", error.message);
  const got = (data ?? {}) as Partial<Record<PermApp, PersonPerm[]>>;
  const apps: PersonApps = PERM_APPS.filter((k) => got[k]?.length).map((k) => ({ app: k, perms: got[k]! }));
  const name = p.full_name || p.username;
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const eligible = p.status === "active" && (p.role === "mentor" || (p.role === "student" && !!p.student_title));
  const today = new Date().toISOString().slice(0, 10);
  const rows = (grants ?? []) as { id: string; scope: string; subteams: string[] | null; expires_on: string | null }[];
  return (
    <>
      <div className={`${box} mb-3 flex flex-wrap items-center gap-x-4 gap-y-3 px-[18px] py-4`}>
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-[#0f766e] text-sm font-bold text-white">{initials}</span>
        <h2 className="!m-0 min-w-0 flex-1 font-display text-xl font-extrabold text-[color:var(--t-title)]">{name}</h2>
        <PersonPicker people={list} who={p.id} />
      </div>
      {error ? <p role="alert" className="text-sm text-[color:var(--p-error-text)]">Couldn&apos;t load this person&apos;s permissions. Reload the page to try again.</p> : (
        <PersonPerms key={p.id} apps={apps} person={{
          id: p.id, name, first: name.split(/\s+/)[0]!, admin: p.is_team_admin,
          about: [roleLabel(p), p.subteam, p.status === "pending" ? "waiting for approval" : null].filter(Boolean).join(" · "),
        }} />
      )}
      {access.lead && (eligible || rows.length > 0) && (
        <section className="mt-6">
          <h3 className={lbl}>Private profile access</h3>
          <p className={`${note} mt-1!`}>Lets {name.split(/\s+/)[0]} read private details on other members&apos; profiles. The same list is in Admin.</p>
          {rows.length > 0 && (
            <ul className={`${box} !mb-4 !mt-0 list-none divide-y divide-[color:var(--t-row-line)] !p-0`}>
              {rows.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-[18px] py-2.5 text-sm">
                  <span><b>{scopeLabel(g.scope)}</b> · {g.subteams?.length ? g.subteams.join(", ") : "Whole team"} · {g.expires_on ? `${g.expires_on < today ? "ended" : "until"} ${formatDate(`${g.expires_on}T12:00:00Z`)}` : "until removed"}</span>
                  <form action={revokeGrant}><input type="hidden" name="id" value={g.id} /><button className="cursor-pointer font-semibold text-[color:var(--p-accent)] hover:underline">Remove</button></form>
                </li>
              ))}
            </ul>
          )}
          {eligible && <GrantForm key={p.id} people={[{ id: p.id, label: name }]} only />}
        </section>
      )}
    </>
  );
}
