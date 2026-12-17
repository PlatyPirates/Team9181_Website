import type { Metadata } from "next";
import { createClient } from "@/utils/supabase/server";
import { getEvtSettings, getTypes, requireEvt } from "@/lib/events-server";
import { driveStatus } from "@/lib/events-drive";
import { disconnectDrive } from "../../actions";
import { Act } from "../../_components/Act";
import { EvtNav } from "../../_components/nav";
import { PageHead, btnCta, btnGhost, errorBox, hintBox, muted, panel, sectionTitle } from "../../_components/ui";
import { DriveDefaultsForm, SettingsForm, TypeForm } from "./SettingsForms";
import { driveRow } from "@/lib/events-drive";

export const metadata: Metadata = { title: "Settings · Team Events" };

const DRIVE_MSG: Record<string, string> = {
  connected: "Google Drive connected. Now pick where uploads go.",
  denied: "Google sign-in was cancelled, or you don't have the Settings permission.",
  expired: "That sign-in took too long. Try again.",
  scope: "Google didn't grant Drive access. Try again and allow access to Google Drive.",
  no_refresh: "Google didn't send a long-term token. Remove the app's access at myaccount.google.com/permissions and connect again.",
  not_configured: "Google sign-in isn't set up on this server yet (same Google OAuth client as the Calendar). See EVENTS-SETUP.md.",
  signed_out: "Sign in to the portal first.",
  error: "Something went wrong connecting Google Drive. Try again.",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string }> }) {
  const ctx = await requireEvt("/portal/events/admin/settings", "settings");
  const q = await searchParams;
  const sb = await createClient();
  const [settings, types, drive, row, { data: cats }] = await Promise.all([
    getEvtSettings(sb),
    getTypes(sb),
    driveStatus(),
    driveRow(),
    sb.from("calendar_categories").select("id, name").eq("archived", false).order("sort"),
  ]);
  const categories = (cats ?? []).map((c) => ({ id: c.id as string, name: c.name as string }));
  const msg = q.drive ? DRIVE_MSG[q.drive] : null;
  return (
    <main className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHead eyebrowText="EVT · Admin" title="Settings" />
      <EvtNav active="settings" ctx={ctx} />

      <section className="mt-6 space-y-3">
        <h2 className={sectionTitle}>Google Drive (photos and videos)</h2>
        {msg && <p className={q.drive === "connected" ? hintBox : errorBox} role="status">{msg}</p>}
        <div className={`${panel} space-y-2`}>
          {drive.connected ? (
            <>
              <p>Connected as <b>{drive.email}</b>. That account must be a member (Content manager) of the Team 9181 Shared drive.</p>
              {drive.error && <p className={errorBox}>Last problem: {drive.error}</p>}
              <div className="flex flex-wrap gap-2">
                <a href="/api/events/drive/connect" className={btnGhost}>Reconnect</a>
                <Act className={btnGhost} action={disconnectDrive} confirm="Disconnect Google Drive? Files already uploaded stay in Drive.">Disconnect</Act>
              </div>
            </>
          ) : (
            <>
              <p>Sign in with the team&apos;s Google account (one that&apos;s a member of the Team 9181 Shared drive) so photos and videos go straight into the team&apos;s folders.</p>
              {!drive.ready && <p className={`text-sm ${muted}`}>Google sign-in isn&apos;t set up on this server yet. See EVENTS-SETUP.md.</p>}
              <a href="/api/events/drive/connect" className={btnCta}>Connect Google Drive</a>
            </>
          )}
        </div>
        <h3 className="pt-2 font-display text-lg font-bold text-[color:var(--p-text)]">Where uploads go</h3>
        <p className={`text-sm ${muted}`}>Each event gets its own folder, made the first time someone uploads. Event types can use a different folder below, and organizers can pick any folder for their event.</p>
        <DriveDefaultsForm id={row?.base_folder_id ?? null} path={row?.base_folder_path ?? null} pattern={row?.folder_pattern ?? "{season} Season/{title}"} connected={drive.connected} />
      </section>

      <section className="mt-8 space-y-3">
        <h2 className={sectionTitle}>Sign-ups, reminders and check-in</h2>
        <SettingsForm s={settings} />
      </section>

      <section className="mt-8 space-y-3">
        <h2 className={sectionTitle}>Event types</h2>
        <p className={`text-sm ${muted}`}>The type decides which hours a check-in counts as in Attendance / Hours, and the Calendar category it gets.</p>
        {types.map((t) => <TypeForm key={t.key} t={t} categories={categories} connected={drive.connected} />)}
        <TypeForm categories={categories} connected={drive.connected} />
      </section>
    </main>
  );
}
