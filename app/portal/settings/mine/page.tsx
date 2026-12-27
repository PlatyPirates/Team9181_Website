import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { requireSettings } from "@/lib/settings-server";
import { appInfo, has } from "@/lib/settings";
import { getCalendarContext } from "@/lib/calendar/server";
import { feedUrlFor } from "@/lib/calendar/feed-url";
import { googleSetupMissing } from "@/lib/calendar/google";
import { getPortalTheme } from "@/lib/portal-theme-server";
import { getAvailableSeason, getSeasonChoice } from "@/lib/portal-seasons-server";
import CopyField from "@/app/portal/calendar/settings/CopyField";
import { resetFeedToken } from "@/app/portal/calendar/actions";
import { PinCard } from "@/app/portal/attendance/me/Prefs";
import PayoutForm from "@/app/portal/purchases/_components/PayoutForm";
import { box } from "@/components/portal/look-classes";
import SettingsShell, { AppChip } from "../_components/shell";
import NeedsMigration from "../_components/NeedsMigration";
import { Line } from "../_components/bits";
import { PREFS } from "@/lib/dashboard";
import { AutoScanLines, BoardLine, QuietLine, DashboardLines, EventStyleLine, SeasonLine, ThemeLine } from "../_components/Mine";

export const metadata: Metadata = { title: "My settings · Settings" };

const go = "whitespace-nowrap text-[13px] font-semibold text-[color:var(--p-accent)]! no-underline hover:underline!";
const quiet = "cursor-pointer text-[13px] font-semibold text-[color:var(--p-accent)] hover:underline";

function Card({ id, app, title, open, children }: { id: string; app: string; title?: string; open?: string; children: ReactNode }) {
  return (
    <section id={id} className={`${box} mb-4 min-w-0 break-inside-avoid scroll-mt-24 px-[18px] pb-2 pt-4`}>
      <div className="mb-3 flex items-center gap-3">
        <AppChip app={app} size={28} />
        <h2 className="!m-0 min-w-0 flex-1 font-display text-lg font-extrabold text-[color:var(--t-title)]">{title ?? appInfo(app).title}</h2>
        {open && <Link href={open} className={go}>Open app →</Link>}
      </div>
      {children}
    </section>
  );
}

export default async function MyPage() {
  const { me, access } = await requireSettings("/portal/settings/mine");
  const sb = await createClient();
  const kiosk = has(access, "attendance", "use");
  const buys = access.open.includes("purchases");
  const [cal, feed, theme, season, choice, { data: att }, { data: payout }, google, { data: dash }] = await Promise.all([
    getCalendarContext(me), feedUrlFor(me.id), getPortalTheme(), getAvailableSeason(), getSeasonChoice(),
    kiosk ? sb.rpc("att_my_prefs") : Promise.resolve({ data: null }),
    buys ? sb.from("pur_payout_prefs").select("method, handle").eq("user_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
    googleLink(me.id),
    sb.from("dash_prefs").select("size_phone, size_wide, open_first, sound").eq("user_id", me.id).maybeSingle(),
  ]);
  const a = (att ?? {}) as { hide_from_board?: boolean; has_pin?: boolean; auto_scan?: boolean; auto_in?: boolean; auto_out?: boolean; can_quiet?: boolean; quiet?: boolean };

  return (
    <SettingsShell access={access} tab="mine" title="My settings" sub="Only about you. Nobody else is changed by anything here.">
      {access.missing && <NeedsMigration />}
      <div className="gap-4 lg:columns-2">
        <Card id="look" app="settings" title="Portal look">
          <ThemeLine theme={theme} />
          {season && <SeasonLine season={{ key: season.key, label: season.label, icon: season.icon, on: choice === season.key }} />}
        </Card>
        <Card id="dashboard" app="dashboard" title="My Dashboard" open="/portal/dashboard"><DashboardLines prefs={{ ...PREFS, ...dash }} /></Card>
        <Card id="calendar" app="calendar" open="/portal/calendar">
          <EventStyleLine mine={cal.myEventStyle} team={cal.teamEventStyle} />
          <Line stack label="My calendar link" hint="Shows team events in Google, Apple or Outlook. Keep it private.">
            {feed && <CopyField label="My calendar link" value={feed} hideLabel />}
            <form action={resetFeedToken}><button className={quiet}>{feed ? "Reset link (the old one stops working)" : "Create my calendar link"}</button></form>
          </Line>
          <Line label="Google Calendar sync" hint={google === "active" ? "Connected" : google ? "Google access ended" : googleSetupMissing().length ? "Not switched on for this site yet" : "Not connected"}>
            <Link href="/portal/calendar/settings#google" className={go}>{google ? "Manage" : "Set up"} in Calendar →</Link>
          </Line>
        </Card>
        {kiosk && (
          <Card id="attendance" app="attendance" open="/portal/attendance">
            {has(access, "attendance", "hide_board") && <BoardLine hidden={!!a.hide_from_board} />}
            <AutoScanLines team={!!a.auto_scan} mine={{ in: !!a.auto_in, out: !!a.auto_out }} />
            {a.can_quiet && <QuietLine quiet={!!a.quiet} />}
            <div className="mb-3 mt-1"><PinCard hasPin={!!a.has_pin} /></div>
          </Card>
        )}
        {buys && (
          <Card id="purchases" app="purchases" open="/portal/purchases">
            <Line stack label="How I get paid back" hint="Only you and whoever pays people back can see this.">
              <PayoutForm method={payout?.method as string | undefined} handle={payout?.handle as string | undefined} />
            </Line>
          </Card>
        )}
        <Card id="profile" app="profile">
          <Line label="Sign-in email, username and password"><Link href="/portal/profile" className={go}>Open Profile →</Link></Line>
          <Line label="My details, photo and who can see them"><Link href="/portal/profile" className={go}>Open Profile →</Link></Line>
        </Card>
      </div>
    </SettingsShell>
  );
}

/** "active", "revoked", or null when they never connected Google. */
async function googleLink(id: string): Promise<string | null> {
  try {
    const { data } = await createAdminClient().from("google_calendar_links").select("status").eq("user_id", id).maybeSingle();
    return (data?.status as string | undefined) ?? null;
  } catch {
    return null;
  }
}
