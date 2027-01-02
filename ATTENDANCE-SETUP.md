# Attendance setup

Attendance v1: check in / check out, live "On deck" list, time fixes with approval,
away notices tied to Calendar meetings, kiosk screen (rotating QR + Find my name with PIN),
leaderboards, Lead metrics and heatmaps. Design: `design_Docs/Attendance App Design.md`.

## Deploy order

1. `npm install` (adds `qrcode-generator` for the kiosk QR code).
2. Run `supabase/migrations/0029_attendance.sql` in the Supabase SQL editor **before** deploying
   the code. It needs 0028 (job schedule) and uses `pgcrypto` from the `extensions` schema
   (on by default in Supabase; the migration stops with a clear message if not).
   It is safe to run again.
3. Run `supabase/migrations/0030_attendance_tracking.sql` (meeting check-in windows, tracked hours
   with write-up/photo/approval, the private `attendance` photo bucket). Also before deploying.
   Then `0031_kiosk_meeting.sql` (today's meeting in the kiosk header; the kiosk works without it)
   and `0032_attendance_hours_format.sql` (Settings > Hours: decimal or hours+minutes, decimal places).
   Then `0040_attendance_entries.sql` (add time entries linked to meetings, delete entries; run it before deploying).
   Then `0131_attendance_celebrate.sql` (the big check-in and check-out screen, Settings > Check-in and
   check-out screen: Fun, Medium, Minimal or Off; run it before deploying, saving Attendance settings needs its column).
4. Deploy. Within the hour the cron copies Calendar meetings into `att_meetings`; saving Attendance
   settings or any calendar event does it right away.
5. Realtime: Supabase → Project Settings → Realtime. Keep "Allow public access" on (the default).
   The database sends a data-free "changed" ping on the public `attendance` channel whenever
   someone checks in or out; pages then re-read the list. If Realtime is off, pages fall back
   to re-reading every 60 seconds.

## First steps for a Lead

- Attendance → Settings: check the meeting categories (defaults to Meeting + Build Night if those
  exist), the season start date for the leaderboard, and Find my name (default: on with PIN,
  only while a mentor is checked in).
- Attendance → Kiosks: Add a kiosk, then open `https://www.team9181.org/kiosk` on the shop
  tablet/TV and type the 6-digit pairing code. Set a staff PIN if you want "Check everyone out"
  on the kiosk.
- Attendance → Permissions: role defaults (students use it; mentors also approve fixes, check
  others in/out and run kiosks; Leads get everything).

## Check in vs. track hours (0030)

- Default button: **Start tracking hours**. From `checkin_before_minutes` (default 30) before a meeting
  until it ends (students: until `student_cutoff_minutes`, default 5, before the end) it is **Check in**
  and the session counts toward that meeting. Later than that, students use Fix a time.
- Tracked sessions need a short write-up (and a photo if Settings says Optional/Required). They count
  once someone with `approve_hours` approves them (defaults: Captains/Sub-Team Leads, mentors, Leads).
  Sub-Team Leads: students on their subteams and those subteams' mentors (shared subteam or mentor
  area). Team Captains: any student or mentor, not Leads. Mentors and Leads: anyone. Never their own.
  Queue: Attendance → Requests.
- The portal home's Attendance tile shows a Check in button while a meeting's window is open.

## Auto check-in and check-out (0102)

- Run `0102_attendance_auto_scan.sql` before deploying; saving Attendance settings needs its columns.
- It's on by default. Leads can turn it off in Attendance → Settings and set the minutes before and after a meeting's start for
  check-in, and before its end for check-out. Members can turn auto check-in and auto check-out off for
  themselves in My hours or Settings → My settings.
- Scanning the kiosk QR code (or typing its code) then checks them in or out with no button to press. Once
  the meeting has ended, a scan checks out anyone still checked in to it, whatever they chose. A check-in left
  open from an earlier meeting is closed at that meeting's end instead.
- **Scan to check in** (Attendance home) opens the camera inside the portal, for phones whose own camera app
  opens the browser instead of the installed app. It works with auto check-in on or off.
- **Undo** (scan page and Attendance home) takes back your own check-in or check-out for 10 minutes.
- **I forgot to check in** shows there too during a meeting, and up to 3 hours after, for someone with no check-in.
  It opens a time entry filled in from the meeting's start; it counts once approved.
- Any other scan shows the usual buttons. Tracked hours still need Stop tracking and a write-up.

## One request per entry (0103)

- Run `0103_attendance_one_request.sql` after 0102 and before deploying.
- **Edit** on an entry (My hours, Requests) sets its start, end and description together. An end earlier than the
  start is the next day, so late nights need no second date. The longest-session setting still applies.
- Tracked hours that aren't approved yet carry the new times themselves; the approver sees the tracked times beside
  them and decides once. If the times changed, that takes someone who approves time fixes, not only tracked hours.
- A waiting request can be changed. Approvers are alerted once, and again only if it was declined and sent back.
  Someone who has the old version open is asked to look again before deciding.
- Team Admins can keep their own requests quiet in My hours or Settings → My settings.

## Forgotten check-outs (0120)

- Run `0120_attendance_close_times.sql` before deploying; saving Attendance settings needs its columns.
- Attendance → Settings → Forgotten check-outs sets when people still checked in are checked out: one time for students,
  one for mentors and other adults, from 8 PM to 6 AM the next day. The adults' one can be off. Both start at 11 PM.
- The database looks every 5 minutes (`cron_tick`) and calls the website only when someone is past their time, also outside
  the background schedule's hours.
- The hours counted end at the meeting's end, or after "Most hours to count when someone forgot" without a meeting.

## Layout

Laid out like Tasks, Inventory and Documentation: `_components/nav.tsx` (`AttPage`) wraps every page and `_components/shell.tsx` draws the tabs
and the phone bar. Cards, buttons and pickers come from `_components/kit.tsx`. No migration.

## Leaderboards (0105)

- Run `0105_attendance_leaderboards.sql` after 0104. Until then the season, Week and Month still work.
- Attendance → Settings → Leaderboards adds a season, a leaderboard for set dates, or one that starts over every
  week, every month, or every N days, weeks or months. They show as choices on the Hours tab, with earlier
  rounds kept behind "← Earlier". Week and Month have the same arrows.
- **Edit** beside each one changes its name, dates and how often it repeats. The first season ("This season") was made by
  0029, starting on the 1st of the month it was run.
- Only a **season** changes the season totals in My hours, People, Metrics and the dashboards.
- "Show on the Attendance home" ticks which ones are on the Attendance home: the season, any others, or several. No hours are ever deleted.

## How it stays cheap on Vercel

- Check in/out, the on-deck list, the kiosk screen and Find my name call Supabase directly from
  the browser. Timers tick in the browser. Nothing polls Vercel.
- The kiosk QR code changes every 30 s but is computed in the kiosk's browser (HMAC with the
  kiosk's secret); the server only checks a code when a phone scans it (`/here/<code>`).
- The leaderboard is cached for 5 minutes and shared by everyone; fix approvals refresh it.
- Forgotten check-outs are looked for inside the database; the website is called only when there is one to close.

## Routes

- `/portal/attendance` (home), `/board`, `/requests`, `/fix`, `/away`, `/me`, `/people`,
  `/people/[id]`, `/metrics`, `/export` (CSV), `/kiosks`, `/admin` (permissions), `/admin/settings`
- `/kiosk` (not signed in; device token from pairing, kept in the browser's localStorage)
- `/here/<code>` (QR target, turns the code into a 10-minute pass) → `/portal/here/<pass>`;
  `/here` → `/portal/here` (type the code by hand)
- Calendar event panel: "Can't make it…? Let mentors know" opens the away form for that meeting.

## Alerts

Email (Resend) and phone push (ntfy) use `notification_prefs.att_email` / `att_push`
(Attendance → My hours → Settings). Sent for: a fix to approve (to approvers), a fix decided
(to the member), and "You forgot to check out" after the nightly close.
Optional env: `ATTENDANCE_FROM_EMAIL` (falls back to `RECRUITING_FROM_EMAIL`).
