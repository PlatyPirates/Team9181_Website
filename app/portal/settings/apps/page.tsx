import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Member } from "@/lib/auth";
import { requireSettings } from "@/lib/settings-server";
import { appInfo, appSettingsHref, has, isPermApp, permsHref, settingsApps, type Access } from "@/lib/settings";
import { getCalendarContext } from "@/lib/calendar/server";
import { getFundingContext } from "@/lib/funding-server";
import { getFinContext } from "@/lib/finance-server";
import { getPurContext } from "@/lib/purchases-server";
import { getTrnContext } from "@/lib/training-server";
import { TeamEventStyle } from "@/app/portal/calendar/settings/EventStyle";
import SponsorSettings from "@/app/portal/sponsors/admin/settings/Sections";
import FinanceSettings from "@/app/portal/finances/admin/settings/Sections";
import PurchaseSettings from "@/app/portal/purchases/admin/settings/Sections";
import TrainingSettings from "@/app/portal/training/admin/settings/Sections";
import AttendanceSettings from "@/app/portal/attendance/admin/settings/Sections";
import EventSettings from "@/app/portal/events/admin/settings/Sections";
import RecruitingSettings from "@/app/portal/recruiting/settings/Sections";
import SiteSettings from "@/app/portal/admin/site/Sections";
import SeasonSettings from "@/app/portal/admin/seasons/Sections";
import AppIcons from "@/app/portal/admin/icon/SiteIconForm";
import { getScoutIcon } from "@/lib/scouting-icon-server";
import { getSiteIcons } from "@/lib/site-icon-server";
import LoadingForm from "@/app/portal/admin/loading/LoadingForm";
import { getLoadingSetting } from "@/lib/loading-art-server";
import ReportSwitch from "@/app/portal/admin/reports/ReportSwitch";
import { publicReports } from "@/lib/reports-server";
import TeamStatsTiles from "@/app/portal/roster/_components/TeamStatsTiles";
import { InvProvider } from "@/app/portal/inventory/_components/shell";
import { SettingsSections as InventorySettings } from "@/app/portal/inventory/_components/Settings";
import { ChecklistsProvider } from "@/app/portal/checklists/_components/shell";
import { SettingsForm as ChecklistSettings } from "@/app/portal/checklists/_components/Admin";
import { TasksProvider } from "@/app/portal/tasks/_components/shell";
import { SettingsForm as TaskSettings } from "@/app/portal/tasks/_components/Settings";
import { DocsProvider } from "@/app/portal/documentation/_components/shell";
import { SettingsSections as DocsSettings } from "@/app/portal/documentation/_components/Settings";
import { CrewSettings } from "@/app/portal/scouting/_components/CrewSettings";
import { box, lbl } from "@/components/portal/look-classes";
import SettingsShell, { AppChip } from "../_components/shell";
import NeedsMigration from "../_components/NeedsMigration";

export const metadata: Metadata = { title: "App settings · Settings" };

type Query = { app?: string; key?: string; done?: string; error?: string };

/** Each app's own settings, drawn by the same component its own page uses. */
async function Body({ app, me, access, q }: { app: string; me: Member; access: Access; q: Query }): Promise<ReactNode> {
  switch (app) {
    case "calendar": return access.lead
      ? <div className={`${box} p-5`}><TeamEventStyle team={(await getCalendarContext(me)).teamEventStyle} /></div>
      : <p className="!m-0 text-sm">Categories and groups each have their own page, linked below.</p>;
    case "sponsors": return <SponsorSettings ctx={await getFundingContext(me)} />;
    case "inventory": return <InvProvider bare><InventorySettings /></InvProvider>;
    case "attendance": return <AttendanceSettings />;
    case "events": return <EventSettings />;
    case "scouting": return <CrewSettings />;
    case "documentation": return <DocsProvider bare><DocsSettings /></DocsProvider>;
    case "training": return has(access, "training", "settings")
      ? <TrainingSettings ctx={await getTrnContext(me)} />
      : <p className="!m-0 text-sm">Training areas have their own page, linked below.</p>;
    case "tasks": return <TasksProvider uid={me.id} bare><TaskSettings /></TasksProvider>;
    case "checklists": return <ChecklistsProvider uid={me.id} bare><ChecklistSettings /></ChecklistsProvider>;
    case "purchases": return <PurchaseSettings ctx={await getPurContext(me)} />;
    case "finances": return <FinanceSettings ctx={await getFinContext(me)} />;
    case "roster": return <TeamStatsTiles isLead />;
    case "recruiting": return <RecruitingSettings />;
    case "website": return (
      <>
        <SiteSettings />
        <section id="website-icon" className="mt-8 scroll-mt-24">
          <h3 className="mb-3 font-display text-xl font-extrabold text-[color:var(--t-title)]">App icons</h3>
          <AppIcons saved={await getSiteIcons()} scouting={await getScoutIcon()} />
        </section>
        <section id="reports" className="mt-8 scroll-mt-24">
          <h3 className="mb-3 font-display text-xl font-extrabold text-[color:var(--t-title)]">Report button</h3>
          <ReportSwitch on={await publicReports()} />
        </section>
        <section id="loading-screen" className="mt-8 scroll-mt-24">
          <h3 className="mb-3 font-display text-xl font-extrabold text-[color:var(--t-title)]">Loading screen</h3>
          <LoadingForm saved={await getLoadingSetting()} />
        </section>
        <section id="seasons" className="mt-8 scroll-mt-24">
          <h3 className="mb-3 font-display text-xl font-extrabold text-[color:var(--t-title)]">Seasonal themes</h3>
          <SeasonSettings saved={{ key: q.key, done: q.done, error: q.error }} back="settings" />
        </section>
      </>
    );
    default: return null;
  }
}

/** The app's other settings, which have pages of their own. */
function also(app: string, a: Access): { label: string; href: string }[] {
  const own: Record<string, { label: string; href: string; on: boolean }[]> = {
    calendar: [
      { label: "Categories", href: "/portal/calendar/admin/categories", on: has(a, "calendar", "manage_categories") },
      { label: "Groups", href: "/portal/calendar/admin/groups", on: has(a, "calendar", "manage_groups") },
    ],
    training: [{ label: "Areas", href: "/portal/training/admin/areas", on: has(a, "training", "manage_areas") }],
    tasks: [
      { label: "Statuses", href: "/portal/tasks/admin/statuses", on: true },
      { label: "Templates", href: "/portal/tasks/admin/templates", on: true },
      { label: "Shop TV", href: "/portal/tasks/admin/tv", on: true },
    ],
    checklists: [
      { label: "Templates", href: "/portal/checklists/templates", on: true },
      { label: "Buildspace screen", href: "/portal/checklists/admin/tv", on: true },
    ],
    documentation: [
      { label: "Folders", href: "/portal/documentation/folders", on: true },
      { label: "Topics", href: "/portal/documentation/topics", on: true },
    ],
  };
  const alerts: Record<string, string> = { recruiting: "join", roster: "", website: "" };
  const hash = alerts[app] ?? app;
  return [
    ...(own[app] ?? []).filter((l) => l.on),
    ...(isPermApp(app) && has(a, app, "manage_permissions") ? [{ label: "Permissions", href: permsHref(app) }] : []),
    ...(isPermApp(app) && has(a, app, "grant_access") ? [{ label: "Student access", href: permsHref(app, "students") }] : []),
    ...(hash && (app === "calendar" || app === "recruiting" || a.open.includes(app)) ? [{ label: "My alerts", href: `/portal/settings#${hash}` }] : []),
  ];
}

export default async function AppSettingsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { me, access } = await requireSettings("/portal/settings/apps");
  const q = await searchParams;
  const apps = settingsApps(access);
  if (!apps.length && !access.missing) redirect("/portal/settings");
  // Computers show the first app beside the list. Phones start on the list alone.
  const picked = apps.find((x) => x.key === q.app);
  const cur = picked ?? apps[0];
  const info = cur && appInfo(cur.key);
  const more = cur ? also(cur.key, access) : [];

  return (
    <SettingsShell access={access} tab="apps" title="App settings"
      sub={<span className={picked ? "max-md:hidden" : ""}>Settings that change an app for the whole team. You see the apps you can change.</span>}>
      {access.missing && <NeedsMigration />}
      {cur && info && (
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
          <nav aria-label="Apps" className={`${box} p-2 ${picked ? "max-md:hidden" : ""}`}>
            {apps.map((x) => (
              <Link key={x.key} href={appSettingsHref(x.key)} aria-current={x.key === cur.key ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg border-l-[3px] px-2 py-2 text-sm font-semibold text-[color:var(--p-text)]! no-underline hover:bg-[color:var(--p-hint-bg)] ${
                  x.key === cur.key ? "border-transparent md:border-[color:var(--p-accent)] md:bg-[color:var(--p-hint-bg)]" : "border-transparent"}`}>
                <AppChip app={x.key} size={28} /><span className="min-w-0 flex-1">{appInfo(x.key).title}</span><span aria-hidden className="text-[color:var(--t-muted)] md:hidden">›</span>
              </Link>
            ))}
          </nav>
          <div className={`min-w-0 ${picked ? "" : "max-md:hidden"}`}>
            <Link href="/portal/settings/apps" className="mb-3 inline-block text-sm font-semibold text-[color:var(--p-accent)]! no-underline md:hidden">‹ All apps</Link>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <AppChip app={cur.key} size={34} />
              <h2 className="!m-0 min-w-0 flex-auto font-display text-[22px] font-extrabold text-[color:var(--t-title)]">{info.title}</h2>
              <Link href={cur.href} className="portal-surface rounded-xl border border-[color:var(--p-border-strong)] bg-[color:var(--p-surface)] px-3.5 py-2 text-[13px] font-bold text-[color:var(--p-accent)]! no-underline hover:bg-[color:var(--p-hint-bg)]">
                {cur.key === "website" ? "Open in Admin" : `Open in ${info.title}`} →
              </Link>
            </div>
            <div key={cur.key} className="min-w-0"><Body app={cur.key} me={me} access={access} q={q} /></div>
            {more.length > 0 && (
              <div className={`${box} mt-6 px-[18px] py-4`}>
                <span className={lbl}>Also for {info.title}</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {more.map((l) => <Link key={l.href} href={l.href} className="rounded-[10px] border border-[color:var(--t-band-line)] px-3 py-1.5 text-[13px] font-bold text-[color:var(--p-accent)]! no-underline hover:bg-[color:var(--p-hint-bg)]">{l.label}</Link>)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </SettingsShell>
  );
}
