import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { createClient } from "@/utils/supabase/server";
import { getCalendarContext } from "@/lib/calendar/server";
import CalendarPage from "../CalendarPage";
import InstallCard from "./InstallCard";
import CopyField from "./CopyField";
import {
  resetFeedToken, saveAlertsForm, saveRemindersForm,
} from "../actions";
import GoogleSync, { loadGoogleSync } from "./GoogleSync";
import { MyEventStyle, TeamEventStyle } from "./EventStyle";
import AllSettingsLink from "@/components/portal/AllSettingsLink";
import { feedUrlFor, siteUrl } from "@/lib/calendar/feed-url";
import { btnCta, btnGhost, card, hintBox, inputBase, labelCls, muted } from "../styles";
import { googleSetupMissing } from "@/lib/calendar/google";
import { REMINDER_CHOICES } from "@/lib/calendar/reminder-choices";

export const metadata: Metadata = { title: "Calendar settings" };

const GOOGLE_NOTICE: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Google Calendar connected. Your events are being copied to the \u201cPlatyPirates\u201d calendar now; a big calendar can take a few minutes." },
  denied: { ok: false, text: "Google access wasn't granted, so nothing was connected." },
  scope: { ok: false, text: "Google didn't grant calendar access. Try again and leave the calendar box ticked on Google's screen." },
  no_refresh: { ok: false, text: "Google didn't send a long-lived sign-in. Remove \u201cPlatyPirates\u201d under myaccount.google.com \u2192 Security \u2192 Third-party access, then connect again." },
  expired: { ok: false, text: "That sign-in took too long or came from another tab. Please try again." },
  not_configured: { ok: false, text: "Google sync isn't set up on this site yet." },
  failed: { ok: false, text: "Something went wrong connecting to Google. Please try again." },
  signed_out: { ok: false, text: "You were signed out. Sign in and try again." },
};

// "Sync now" waits for Google.
export const maxDuration = 60;

export default async function CalendarSettingsPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const member = await requireMember("/portal/calendar/settings");
  const ctx = await getCalendarContext(member);
  const sb = await createClient();
  const { data: prefs } = await sb
    .from("notification_prefs")
    .select("*")
    .eq("user_id", member.id)
    .maybeSingle();
  const phoneReady = !!(prefs?.ntfy_enabled && prefs?.ntfy_topic);
  const alertEmail = prefs?.cal_alert_email !== false;
  const alertPush = prefs?.cal_alert_push !== false;
  const notice = GOOGLE_NOTICE[(await searchParams).google ?? ""];
  const googleMissing = googleSetupMissing();
  const { link: google, hidden, schedule } = await loadGoogleSync(member.id);
  const canManage = ctx.perms.includes("manage_permissions");

  const feedUrl = await feedUrlFor(member.id);
  const publicUrl = `${siteUrl()}/api/calendar/public.ics`;
  const webcal = (u: string) => u.replace(/^https?:/, "webcal:");

  return (
    <CalendarPage active="settings" perms={ctx.perms} over="CALENDAR" title="Subscribe & settings" actions={<AllSettingsLink app="calendar" />}>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <InstallCard />
        <section className={`${card} p-5`}>
          <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Subscribe in your calendar app</h2>
          <p className={`mt-2 text-sm ${muted}`}>
            Your personal link shows every team event you can see (and your personal events), following the group filter on the calendar page.
            Keep it private: anyone with the link can read it.
          </p>
          {feedUrl ? (
            <div className="mt-4 grid gap-3">
              <CopyField label="Your personal calendar link" value={feedUrl} />
              <div className="flex flex-wrap gap-2 text-sm">
                <a className={btnGhost} href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal(feedUrl))}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
                <a className={btnGhost} href={webcal(feedUrl)}>Add to Apple / Outlook</a>
              </div>
              <form action={resetFeedToken}>
                <button className={`text-xs ${muted} underline`}>Reset link (the old one stops working)</button>
              </form>
            </div>
          ) : (
            <form action={resetFeedToken} className="mt-4">
              <button className={btnCta}>Create my calendar link</button>
            </form>
          )}
          <p className={`mt-4 ${hintBox} text-xs`}>
            Calendar apps check these links on their own schedule. Google can take 12 to 24 hours to show changes; Apple and Outlook are usually faster.
            For instant updates in Google, use <a href="#google" className="underline">Google Calendar sync</a> below instead.
          </p>
          <div className="mt-4">
            <span className={labelCls}>Public team calendar (anyone)</span>
            <CopyField label="Public calendar link" value={publicUrl} hideLabel />
          </div>
        </section>

        <section id="notifications" className={`${card} p-5`}>
          <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Reminders and alerts</h2>
          <p className={`mt-1 text-sm ${muted}`}>
            Every app&apos;s alerts are together in{" "}
            <a href="/portal/settings" className="text-[color:var(--p-accent)] underline">Settings</a>. Phone alerts are{" "}
            {phoneReady ? "set up" : "not set up yet"}.
          </p>

          <details id="reminders" className="group mt-4 scroll-mt-24 rounded-lg border border-[color:var(--p-border)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="font-display text-lg font-extrabold text-[color:var(--p-text)]">Event reminders</span>
                <span className={`ml-2 text-xs ${muted}`}>
                  {prefs?.cal_reminders
                    ? `On · ${REMINDER_CHOICES.find((c) => c.minutes === (prefs?.cal_reminder_minutes ?? 60))?.label ?? ""}`
                    : "Off"}
                </span>
              </span>
              <span aria-hidden="true" className="text-[color:var(--p-accent)] transition-transform group-open:rotate-180">▾</span>
            </summary>
            <form action={saveRemindersForm} className="grid gap-3 border-t border-[color:var(--p-border)] px-4 py-4 text-sm">
              <p className={muted}>
                {google && google.status === "active"
                  ? "Google Calendar sends your reminders now. Turn these on too only if you also want an email or phone push."
                  : "Get a reminder before each event you can see (skipped for events you said you can\u2019t go to). With Google sync on, Google sends reminders instead."}
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="cal_reminders" defaultChecked={Boolean(prefs?.cal_reminders)} /> Remind me
              </label>
              <label className="flex flex-wrap items-center gap-2">
                <span>When</span>
                <select name="cal_reminder_minutes" defaultValue={String(prefs?.cal_reminder_minutes ?? 60)} className={inputBase}>
                  {REMINDER_CHOICES.map((c) => (
                    <option key={c.minutes} value={c.minutes}>{c.label}</option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-4">
                <label className={`flex items-center gap-2 ${phoneReady ? "" : "opacity-50"}`}>
                  <input
                    type="checkbox"
                    name="cal_reminder_ntfy"
                    defaultChecked={phoneReady && prefs?.cal_reminder_ntfy !== false}
                    disabled={!phoneReady}
                  />
                  Phone push
                </label>
                {!phoneReady && prefs?.cal_reminder_ntfy !== false ? (
                  // Keep the choice while phone push isn't set up yet.
                  <input type="hidden" name="cal_reminder_ntfy" value="on" />
                ) : null}
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="cal_reminder_email" defaultChecked={prefs?.cal_reminder_email === true} /> Email
                </label>
              </div>
              {!phoneReady ? (
                <p className={`text-xs ${muted}`}>
                  Phone push is off until you{" "}
                  <a href="/portal/settings#phone" className="text-[color:var(--p-accent)] underline">set up phone alerts in Settings</a>.
                </p>
              ) : null}
              <p className={`text-xs ${muted}`}>All-day events are reminded as if they start at 7 AM. Reminders can arrive up to 10 minutes early.</p>
              <div>
                <button className={btnGhost}>Save reminders</button>
              </div>
            </form>
          </details>

          <details id="alerts" className="group mt-3 scroll-mt-24 rounded-lg border border-[color:var(--p-border)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span>
                <span className="font-display text-lg font-extrabold text-[color:var(--p-text)]">Alerts</span>
                <span className={`ml-2 text-xs ${muted}`}>{alertEmail || (alertPush && phoneReady) ? "On" : "Off"}</span>
              </span>
              <span aria-hidden="true" className="text-[color:var(--p-accent)] transition-transform group-open:rotate-180">▾</span>
            </summary>
            <form action={saveAlertsForm} className="grid gap-3 border-t border-[color:var(--p-border)] px-4 py-4 text-sm">
              <p className={muted}>When a request needs your approval, or your request was approved or not.</p>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="cal_alert_email" defaultChecked={alertEmail} /> Email
              </label>
              <label className={`flex items-center gap-2 ${phoneReady ? "" : "opacity-50"}`}>
                <input type="checkbox" name="cal_alert_push" defaultChecked={phoneReady && alertPush} disabled={!phoneReady} /> Phone push
              </label>
              {/* Keep the choice while phone push isn't set up yet. */}
              {!phoneReady && alertPush && <input type="hidden" name="cal_alert_push" value="on" />}
              <div>
                <button className={btnGhost}>Save</button>
              </div>
            </form>
          </details>
        </section>

        <section id="look" className={`${card} p-5 lg:col-span-2`}>
          <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Calendar look</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <MyEventStyle mine={ctx.myEventStyle} team={ctx.teamEventStyle} />
            {member.role === "lead" && <TeamEventStyle team={ctx.teamEventStyle} />}
          </div>
        </section>

        {member.role === "lead" && (
          <p className={`${hintBox} lg:col-span-2`}>
            The background schedule, public calendar refresh and daily server-time budget are under{" "}
            <a href="/portal/admin/site" className="underline">Admin → Site &amp; server usage</a>.
          </p>
        )}

        <GoogleSync
          link={google}
          hidden={hidden}
          schedule={schedule}
          missing={googleMissing}
          notice={notice}
          isLead={member.role === "lead"}
          canManage={canManage}
        />
      </div>
    </CalendarPage>
  );
}
