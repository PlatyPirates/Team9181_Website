import { DateTime } from "luxon";
import { createAdminClient } from "@/utils/supabase/admin";
import { CAL_TZ } from "@/lib/calendar/types";
import { disconnectGoogle, saveGoogleScheduleForm, setGoogleMode, syncGoogleNow, unhideGoogleEvent } from "../actions";
import { btnCta, btnGhost, btnSmall, card, errorBox, hintBox, inputBase, labelCls, muted } from "../styles";
import PendingButton from "./PendingButton";

interface GoogleLink {
  google_email: string | null;
  status: string;
  mode: string;
  last_error: string | null;
  last_synced_at: string | null;
  dirty: boolean;
}

interface HiddenEvent {
  event_id: string;
  on_date: string;
  title: string;
}

interface Schedule {
  every_minutes: number;
  /** null = with the background job; 0 = only "Sync now". */
  google_push_minutes: number | null;
  google_pull_minutes: number | null;
}

/** What the Google card shows. `schedule` is null until migration 0106 has run, and two-way needs it too. */
export async function loadGoogleSync(uid: string): Promise<{ link: GoogleLink | null; hidden: HiddenEvent[]; schedule: Schedule | null }> {
  try {
    const admin = createAdminClient();
    const [{ data: link }, { data: schedule }, { data: hidden }] = await Promise.all([
      admin.from("google_calendar_links").select("google_email, status, mode, last_error, last_synced_at, dirty").eq("user_id", uid).maybeSingle(),
      admin.from("cron_schedule").select("every_minutes, google_push_minutes, google_pull_minutes").maybeSingle(),
      admin.from("calendar_hidden_events").select("event_id, on_date, calendar_events(title)").eq("user_id", uid).order("hidden_at", { ascending: false }).limit(50),
    ]);
    return {
      link: (link as GoogleLink | null) ?? null,
      schedule: (schedule as Schedule | null) ?? null,
      hidden: (hidden ?? []).map((h) => ({
        event_id: h.event_id as string,
        on_date: h.on_date as string,
        title: (h.calendar_events as unknown as { title: string } | null)?.title ?? "Event",
      })),
    };
  } catch {
    return { link: null, hidden: [], schedule: null };
  }
}

const CHOICES = [5, 10, 15, 20, 30, 60, 120, 240, 0];
const every = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? "hour" : `${m / 60} hours`);

/** "about every 30 minutes", or how else that direction runs. */
function pace(own: number | null, background: number): string {
  const m = own ?? background;
  if (m) return `about every ${every(m)}`;
  return own === 0 ? "only when you press Sync now" : "once a night, or when you press Sync now";
}

export default function GoogleSync({ link, hidden, schedule, missing, notice, isLead, canManage }: {
  link: GoogleLink | null;
  hidden: HiddenEvent[];
  schedule: Schedule | null;
  missing: string[];
  notice?: { ok: boolean; text: string };
  isLead: boolean;
  canManage: boolean;
}) {
  const twoWay = link?.mode === "two_way";
  return (
    <section id="google" className={`${card} p-5 lg:col-span-2`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Google Calendar sync</h2>
      <p className={`mt-2 max-w-3xl text-sm ${muted}`}>
        Connect your Google account to get a separate &ldquo;PlatyPirates&rdquo; calendar with the team events you can see and your personal ones,
        with Google&apos;s own reminders (30 minutes before, popup; change it in Google under the calendar&apos;s settings).
        The portal only touches that one calendar, never your others.
      </p>
      {notice && <p className={`mt-4 ${notice.ok ? hintBox : errorBox}`} role="status">{notice.text}</p>}
      {missing.length > 0 && !link ? (
        <p className={`mt-4 ${hintBox}`}>
          Google sync isn&apos;t switched on for this site yet.
          {canManage && (
            <> Missing setting{missing.length > 1 ? "s" : ""} on Vercel: <code>{missing.join(", ")}</code>.</>
          )}
        </p>
      ) : link ? (
        <div className="mt-4 grid grid-cols-1 gap-4 text-sm">
          <p>
            Connected as <strong>{link.google_email ?? "your Google account"}</strong>.{" "}
            {link.status === "revoked" ? (
              <span className="text-[color:var(--p-error-text)]">Google access ended. Connect again to resume.</span>
            ) : link.last_synced_at ? (
              <span className={muted}>
                Last synced {DateTime.fromISO(link.last_synced_at).setZone(CAL_TZ).toFormat("LLL d 'at' h:mm a 'CT'")}
                {link.dirty ? " (an update is queued)" : ""}.
              </span>
            ) : (
              <span className={muted}>First sync in progress.</span>
            )}
          </p>
          {link.last_error && link.status !== "revoked" && <p className={errorBox}>Last sync problem: {link.last_error}</p>}

          {link.status === "revoked" ? (
            <div><a className={btnCta} href="/api/calendar/google/connect">Connect again</a></div>
          ) : (
            <>
              <form action={syncGoogleNow}>
                <PendingButton className={btnGhost} busy="Syncing…">Sync now</PendingButton>
              </form>
              <form action={setGoogleMode} className="grid grid-cols-1 gap-2 rounded border border-[color:var(--p-border)] p-3">
                <span className={labelCls}>Direction</span>
                <label className="flex items-start gap-2">
                  <input type="radio" name="mode" value="two_way" defaultChecked={twoWay} disabled={!schedule} className="mt-1" />
                  <span>
                    <strong>Two-way.</strong>{" "}
                    <span className={muted}>
                      Events you add in Google become personal events here, and edits come back if you could make them in the portal.
                      Deleting a team event in Google only hides it from your Google calendar; deleting your own personal event deletes it here too.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="mode" value="push" defaultChecked={!twoWay} className="mt-1" />
                  <span>
                    <strong>Portal to Google only.</strong>{" "}
                    <span className={muted}>What you change in Google stays there, until that event changes in the portal and replaces it.</span>
                  </span>
                </label>
                {!schedule && isLead && <p className={`text-xs ${muted}`}>Run migration 0106_google_two_way.sql in Supabase to turn two-way on.</p>}
                <div><PendingButton className={btnGhost} busy="Saving and syncing…">Save direction</PendingButton></div>
              </form>
            </>
          )}

          {hidden.length > 0 && (
            <details className="rounded border border-[color:var(--p-border)] p-3">
              <summary className="cursor-pointer">Hidden from your Google calendar ({hidden.length})</summary>
              <p className={`mt-2 text-xs ${muted}`}>You deleted these in Google. They&apos;re still on the portal&apos;s calendar.</p>
              <ul className="mt-2 grid gap-2">
                {hidden.map((h) => (
                  <li key={`${h.event_id}${h.on_date}`}>
                    <form action={unhideGoogleEvent} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="event" value={h.event_id} />
                      <input type="hidden" name="date" value={h.on_date} />
                      <span>{h.title}{h.on_date ? ` on ${DateTime.fromISO(h.on_date).toFormat("LLL d, yyyy")}` : ""}</span>
                      <PendingButton className={btnSmall} busy="Adding…">Show again</PendingButton>
                    </form>
                  </li>
                ))}
              </ul>
              {hidden.length > 1 && (
                <form action={unhideGoogleEvent} className="mt-3">
                  <PendingButton className={btnSmall} busy="Adding…">Show all again</PendingButton>
                </form>
              )}
            </details>
          )}

          <form action={disconnectGoogle} className="flex flex-wrap items-center gap-3 rounded border border-[color:var(--p-border)] p-3">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="remove_calendar" defaultChecked /> Also delete the PlatyPirates calendar from my Google account
            </label>
            <button className={btnGhost}>Disconnect Google</button>
          </form>
        </div>
      ) : (
        <div className="mt-4">
          <a className={btnCta} href="/api/calendar/google/connect">Connect Google Calendar</a>
          <p className={`mt-2 text-xs ${muted}`}>
            Google may show an &ldquo;unverified app&rdquo; notice until the team&apos;s Google app is verified. It&apos;s safe to continue.
          </p>
        </div>
      )}

      {schedule && (isLead ? (
        <form action={saveGoogleScheduleForm} className="mt-5 grid grid-cols-1 gap-3 border-t border-[color:var(--p-border)] pt-4 text-sm sm:grid-cols-2">
          <h3 className="font-display text-lg font-extrabold text-[color:var(--p-text)] sm:col-span-2">How often it syncs (whole team)</h3>
          {([
            ["push", "Portal → Google", schedule.google_push_minutes],
            ["pull", "Google → portal", schedule.google_pull_minutes],
          ] as const).map(([name, label, value]) => (
            <label key={name} className="grid min-w-0 grid-cols-1 gap-1">
              <span className={labelCls}>{label}</span>
              <select name={name} defaultValue={value ?? ""} className={`w-full min-w-0 ${inputBase}`}>
                <option value="">With the background job ({schedule.every_minutes ? `every ${every(schedule.every_minutes)}` : "paused"})</option>
                {CHOICES.map((m) => <option key={m} value={m}>{m ? `Every ${every(m)}` : "Only with Sync now"}</option>)}
              </select>
            </label>
          ))}
          <div className="sm:col-span-2">
            <PendingButton className={btnGhost} busy="Saving…">Save times</PendingButton>
          </div>
          <p className={`text-xs sm:col-span-2 ${muted}`}>
            Runs only during the background schedule&apos;s hours and stops when the day&apos;s server time is used up (both under{" "}
            <a href="/portal/admin/site" className="underline">Admin → Site &amp; server usage</a>). Portal → Google only runs when something changed.
            Google → portal has to look every time, so short intervals there use the most server time.
          </p>
        </form>
      ) : link?.status === "active" && (
        <p className={`mt-4 text-xs ${muted}`}>
          Portal changes reach Google {pace(schedule.google_push_minutes, schedule.every_minutes)}.
          {twoWay && <> Google changes reach the portal {pace(schedule.google_pull_minutes, schedule.every_minutes)}.</>}
        </p>
      ))}
    </section>
  );
}
