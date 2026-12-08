# Attendance App: Design Doc

Dec 7, 2026 · SirFelix

> Source of truth: the Claude Doc at https://claude.ai/artifact/SYYG3wXzjM6QkuYsgcjBGa (exported 2026-12-08). Mockup images are in `attendance-mockups/`.

## Summary

Attendance is a portal app that records when members are at the shop. Anyone can check in or out with one tap from the portal, or by scanning a QR code on a kiosk screen at the meeting. The main page shows who is here right now. If someone forgets, they ask for a time fix and a mentor or Lead approves it. Leads get dashboards and day/time heatmaps to plan the meeting schedule, and everyone sees two leaderboards of hours since a Lead-chosen start date.

v1 ships check in/out, the live list, kiosk mode, time-fix requests, leaderboards and Lead metrics. v2 adds a quick photo or note at check-out about what you worked on.

**Goals**

- Checking in takes one tap (or one scan and one tap) and is impossible to get wrong.
- Everyone can see who is in the shop right now.
- Forgotten check-ins and check-outs get fixed through an approved request, not by editing your own hours.
- Leads can see patterns (which days and hours people actually come) and change the schedule to fit.
- Hours are friendly competition, not surveillance: leaderboards for fun, opt-out for adults.

**Not goals (v1)**

- Location tracking or geofencing.
- Payroll-style timesheets or signatures.
- Attendance rules that block anything (travel team eligibility, etc.). Hours goals are a Later idea (v2).

### What to call it

Recommendation: keep the app name **Attendance** (it is already the tile name and is clear to Leads and parents), and use **Check in / Check out** on the buttons. Totals are always shown as **hours**.

| Term | Verdict |
| --- | --- |
| Check in / Check out | **Recommended.** Short, friendly, what people already say at events and doctor's offices. Reads naturally on a kiosk. |
| Clock in / Clock out | Sounds like a job. Fine for mentors, odd for 14-year-olds. |
| Sign in / Sign out | Collides with signing in to the portal itself ("sign in to sign in"). |
| Hours | Good for the totals and leaderboard, not for the action. |

Pirate flavor, optional: the live list is titled **On deck** ("12 on deck now"), and the kiosk banner says "All hands, check in!". The buttons stay plain words so nobody has to think.

## Who does what

| Who | What they do in Attendance |
| --- | --- |
| Student | Check in/out (portal or kiosk scan), see who is on deck, see own hours and history, request a time fix, appear on the student leaderboard (cannot opt out). |
| Captain / Sub-Team Lead | Same as a student. Optional override: approve time fixes for their own subteam. |
| Mentor | Same as above for themselves, plus approve time fixes, run a kiosk, check someone in or out by hand. Can hide themselves from the leaderboard. |
| Lead | Everything mentors do, plus edit any session directly, see metrics and heatmaps, export CSV, set the leaderboard start date, and manage settings and permissions. |
| Parent / Volunteer | Can check in and out if they help at the shop (counted on the mentor board, opt-out). Optional: see their linked student's hours. |
| Kiosk screen | A shared screen (TV, laptop, tablet) that is not logged in as anyone. Shows a rotating QR code, a short code, and the live grid of who is checked in with running timers. |

## Checking in and out

### The Attendance home page (/portal/attendance)

Top to bottom, the same for everyone:

1. **The big button.** One full-width card with your photo and status. Checked out: a large burgundy **Check in** button. Checked in: "On deck since 3:42 PM · 1h 18m" with a live timer and a large **Check out** button. That is the whole interaction.
2. **On deck now.** A grid of profile tiles for everyone checked in, each with name, subteam chip and running time. Mentors and Leads see a small menu on each tile (Check out, Edit). Updates live.
3. **My hours.** This week, this season (since the leaderboard start date), and a short list of recent sessions. Each session has a "Fix time" link.
4. **Leaderboard preview.** Top 5 of your board and your own rank, with a link to the full page.

The portal dashboard's Attendance tile also gets a small Check in / Check out button, so members do not even need to open the app.

### Rules

- One open session per person. Tapping Check in while checked in does nothing harmful (it shows your current session).
- Check out closes the open session at the current time. Sessions under 2 minutes are dropped as accidental taps.
- Mentors and Leads can check someone in or out from their tile (e.g. a student whose phone died). Those sessions are marked "by Ms. Lee".
- Where a session came from is recorded: app, kiosk, by a mentor, or approved fix. Leads can see it; it does not change the hours.

### Forgotten check-outs

The most common problem is leaving without checking out. Every night at 11:59 PM (Chicago) a cron job closes any open session:

- If the session overlaps a Calendar meeting, it closes at that meeting's end time.
- Otherwise it closes after a Lead-set maximum (default 4 hours after check-in).
- The session is flagged **Auto-closed**, the member gets a push/email ("You forgot to check out Tuesday. Fix it?") with a link straight to the fix form.

A Lead can also press **Check everyone out** on the kiosk or live list at the end of a meeting.

### Live updates

The live list and the kiosk use Supabase Realtime on the sessions table (inserts and updates), falling back to a 60-second refresh straight from Supabase (paused while the tab is hidden). Running timers tick in the browser from each session's start time, so there is no server load per second.

### Keeping Vercel CPU low

Vercel's Hobby plan has about 4 hours of Active CPU a month, so Attendance is built so that the things that repeat (timers, live updates, QR rotation, kiosk refresh) never run on Vercel. Vercel only does work when a person does something.

| What | Where it runs | Vercel CPU |
| --- | --- | --- |
| Running timers (every second) | In the browser, from each session's start time | None |
| Live list and kiosk grid updates | Supabase Realtime: the browser holds a websocket to Supabase directly | None |
| Fallback refresh (every 60 s, only if Realtime drops) | Browser queries Supabase directly with supabase-js; paused while the tab is hidden | None |
| QR code rotation (every 30 s) | Computed in the kiosk's browser, like an authenticator app (TOTP from the kiosk's secret). The server only checks the code when someone scans | None until a scan |
| Kiosk data (grid, Find my name list) | Kiosk gets its own short-lived Supabase token at pairing, with RLS that lets it read only the on-deck view and the name list. It talks to Supabase directly and renews the token once every 12 hours | One tiny call per 12 h |
| Check in / Check out tap | One Postgres function (`att_check_in` / `att_check_out`) called from the browser with supabase-js, RLS-checked | None |
| Kiosk scan page and Find my name check-in | One small server route (validates the rotating code or PIN, then calls the same function) | A few ms per tap |
| Leaderboard and metrics | SQL functions in Postgres; pages use "use cache" with a 5-minute lifetime, so 20 people opening the leaderboard cost one render | Small, on demand |
| Nightly auto-close | Runs inside the existing calendar cron through `claim_daily_job`, once a day | Once a day |
| Notifications (fix decided, forgot to check out) | Sent only when the event happens, batched in the daily job where possible | Per event |

Rough estimate for a 4-hour meeting with 25 people and one kiosk: about 50 check-in/out taps and 25 scans, well under 10 seconds of Vercel CPU for the whole meeting. The kiosk itself costs nothing while it sits on the wall. Supabase does the work instead, and the free tier's Realtime limits (200 concurrent connections, 2 million messages a month) are far above what one team uses.

Rules for the build: no polling through Next.js routes, no `revalidatePath` on check-in (the live list updates through Realtime, not by re-rendering), no server-side per-second work, and the kiosk page is a static shell with all data loaded from Supabase in the browser.

## Kiosk mode

A kiosk is any screen at the meeting (shop TV, old laptop, tablet on a stand) that shows the QR code and the live grid. It is meant to be left running, so it is **not logged in as the Lead** who set it up.

### Setting one up

1. A mentor or Lead opens Attendance → Kiosks → **New kiosk**, names it ("Shop TV") and picks a theme (light, dark, Heritage).
2. The portal shows a one-time pairing link and a 6-digit pairing code. They open the link on the kiosk device (or go to team9181.org/kiosk and type the code).
3. The device gets a long-lived kiosk cookie and goes full screen. The mentor can now sign out of the portal on that device, or never sign in there at all.
4. Kiosks are listed with last-seen time; any Lead can rename, pause or revoke one. Revoking instantly blanks that screen.

### What the kiosk shows

- **Left third:** a big QR code, under it the short code (e.g. **K7-4QX**) and the URL team9181.org/here for people who would rather type. A thin bar under the QR shows the code refreshing.
- **Right two thirds:** the live grid, one tile per person checked in: photo or avatar, first name and last initial, subteam color strip, and a running timer (1:18:42) that ticks every second. Newest check-ins animate in at the top; tiles fade out on check-out. Students and adults are in two groups.
- **Header:** team logo, today's date and meeting (from Calendar), and a count: "14 on deck · 3 mentors".
- **Footer button (for mentors):** Check everyone out. It asks for a mentor PIN so a student cannot press it.

### The scan, step by step

1. Student points their phone camera at the QR. It opens team9181.org/here/K7-4QX.
2. If they are already logged in to the portal on that phone (the usual case, the portal session lasts weeks), they land straight on the **Check in / Check out** page. If not, they log in once and are sent back.
3. The page shows their photo, name and current status, and two large buttons stacked full-width: **Check in** (green) and **Check out** (burgundy). The button that does not apply is greyed out with a hint ("You're checked in since 3:42 PM"), so the right choice is obvious.
4. Tapping it records the session with source = kiosk, shows a big check mark and "Welcome aboard, Maya!" (or "See you next time, 2h 41m today"), and the kiosk grid updates within a second.

After the first time, it is one scan and one tap. Students can also add the /here page to their home screen; when a kiosk is running it works without scanning (see open question on requiring the kiosk).

### Keeping it honest

- The QR code **rotates every 30 seconds** (a signed code with a 90-second grace window). A photo of the QR texted to a friend at home stops working within two minutes.
- Each kiosk can be tied to a **Calendar location**; check-ins via kiosk show that location in the Lead's history.
- The kiosk page has no personal data beyond first names, avatars and timers, and no buttons that change anyone else's record (except the PIN-protected check-everyone-out).

### About the barcode

Phone cameras open QR codes, but iPhone and most Android cameras will not open a URL from a 1-D barcode, so a barcode on the kiosk screen would not help phone users. The useful version of "barcode" is the reverse: each member gets a **personal badge code** (a QR and a Code 128 barcode on their Profile, printable on a lanyard card), and the kiosk reads it with its webcam or a $20 USB scanner. Scan your badge and you toggle in or out with no phone at all, which covers students without phones or with a dead battery. Proposed for v1.1; see open questions.

### Find my name (search on the kiosk)

A third way to check in, for kiosks with a touchscreen or a keyboard and mouse: no phone, no code, no badge. Leads turn it on or off in Attendance → Admin → Settings, for all kiosks or per kiosk.

1. Under the QR code the kiosk shows a big **Find my name** button.
2. Tapping it opens a full-screen search with an on-screen keyboard. After two letters it shows matching people as large tiles (avatar, first name, last initial, subteam). Each tile already says whether that person is checked in.
3. Tap your tile. The next screen shows your photo and the same two big buttons as the phone page: **Check in** and **Check out**, with the one that does not apply greyed out.
4. If the Lead turned on **Require a PIN**, a 4-digit keypad appears first. Members set their kiosk PIN in Profile → Attendance. A wrong PIN 5 times locks that name on that kiosk for 10 minutes.
5. A check mark and "Welcome aboard, Maya!", then the kiosk goes back to the grid. It also returns to the grid after 15 seconds with no taps, so nobody's name is left on screen.

Details:

- Sessions started this way are tagged source = **kiosk search**, so Leads can see how often it is used and spot someone checking in a friend.
- The search only lists active members (students, mentors, Leads, volunteers who have checked in before). Parents without hours and pending accounts do not show.
- To keep Vercel CPU low, the kiosk loads the member list (first name, last initial, avatar, subteam) once when it starts and every 30 minutes, and filters it in the browser. Only the check-in itself calls the server.
- Lead settings: **Name search on kiosk** (Off / On / On with PIN), and an optional **Only while a mentor is checked in** switch, so the feature is available during supervised meetings only.

## Time-fix requests

Nobody edits their own hours directly. They ask, and someone else approves.

### Asking

From "My hours", any session has **Fix time**, and the page has **I forgot to check in** for a day with no session at all. The form is three fields:

- **What to fix:** Check-in time, Check-out time, or Add a missing session (date + in + out).
- **The right time:** a time picker that defaults to the nearest Calendar meeting start or end, since that is usually the answer.
- **Why:** a short required note ("Phone died, got here at 4").

While you are checked in, the big card also has a small "I got here earlier" link, which is the most common case (forgot to check in until halfway through).

The original session keeps counting with its recorded times until the fix is approved. A pending fix shows as a yellow "Fix pending" chip on the session.

### Approving

- Requests go to a queue at Attendance → Requests, with a count badge on the tab. Approvers get a push/email (digest option, like Training sign-offs).
- Each row shows the person, the session as recorded, the requested change side by side, the reason, and context that helps decide: when the Calendar meeting ran, and whether a kiosk or another member saw them (e.g. "Kiosk check-ins started at 3:55 PM that day").
- **Approve**, **Approve with change** (edit the time first) or **Decline** with a note. The member is notified either way.
- You cannot approve your own request. Leads' requests go to another Lead or a mentor.
- Every change keeps an audit trail: original times, new times, who approved, when. Leads can see it on the session.

### Limits (Lead-set)

- Requests older than **14 days** cannot be filed (keeps the fixes honest and close to memory).
- A single session can be at most **12 hours**.
- Optional: auto-approve fixes of **15 minutes or less**. Off by default.

## Away notices (blocking out time)

Members can say ahead of time that they will miss a meeting, leave early, arrive late, or join only online. It takes about ten seconds and shows up on the team Calendar.

### Posting one

From the Attendance home page (**I'll be away**) or straight from a meeting on the Calendar (**Can't make it?** on the event popover). The form:

- **When:** pick one or more upcoming meetings from a list (the usual case), or a date range for vacations ("Dec 20 – Jan 3").
- **How:** Not coming · Arriving late (time) · Leaving early (time) · Joining online.
- **Note (optional):** "Band concert", "Driving test". Visible to mentors and Leads only.
- **Repeat (optional):** every week on the same day, until a date ("I have swim every Tuesday until March").

It can be edited or deleted until the meeting starts. No approval needed: it is a heads-up, not a request.

### On the Calendar

- Each meeting shows an attendance line under the title: "18 expected · 3 away · 2 online · 1 late". Clicking it lists names.
- A personal Calendar filter, **My away time**, shows your own notices as grey blocks so you can see your month at a glance.
- Away notices never create Calendar events of their own, so the team calendar does not fill up with clutter. They hang off existing meetings (or the date range).
- Synced Google calendars (from Calendar v1.1) get nothing new; the expected count only lives in the portal.

### On the kiosk and live list

- People with a "Joining online" notice for today can check in from anywhere without a kiosk scan. Their session is marked **Online** (a small laptop icon on their tile), and the kiosk shows them in a separate "Online" row.
- The kiosk header shows "14 on deck · 2 online · 4 away" so the mentor knows who is missing without asking.

### For Leads

- Metrics count away notices separately from no-shows: a meeting with 20 expected, 15 present, 3 away and 2 unexplained reads very differently from 5 unexplained.
- Heatmaps can overlay planned absences, which shows when people know in advance they cannot come (e.g. Saturdays during sports season), the best signal for moving a meeting.
- Online hours count on the leaderboard by default; a Lead setting can count them at a reduced rate or not at all.
- Optional nudge: a student who misses 3 meetings in a row with no notice gets a friendly "Everything ok?" message, and their mentor sees a flag. Off by default.

## Leaderboards

A page at Attendance → Leaderboard with two tabs: **Students** and **Mentors & volunteers**. Everyone in the portal can see both.

- **Counting window:** cumulative hours from a **start date** a Lead sets in Settings (e.g. Kickoff, Jan 10) to today. Leads can also set an optional end date to freeze a season's board. Past seasons stay viewable from a season picker.
- **Each row:** rank, avatar, name, subteam chip, total hours, a small bar, and meetings attended. The top three get gold/silver/bronze rings. Your own row is pinned and highlighted even if you are 30th.
- **Filters:** All / by subteam, and This week / This month / Whole season, so a new student can still win a week.
- **What counts:** closed sessions only (open sessions show as "+ live" but do not change rank until checkout). Approved fixes count. Online sessions count unless a Lead turns that off.
- **Students** are always on the student board (Captains and Sub-Team Leads included). They cannot hide.
- **Mentors, Leads, parents and volunteers** are on the second board by default and can hide themselves with one switch in Profile → Attendance ("Show me on the leaderboard"). Hidden people are simply left out of the ranking; their hours still count in Lead metrics.
- Leads can exclude a specific session from the leaderboard (e.g. an all-day travel event) without deleting it, with a reason kept in the audit trail.

## Lead metrics

A **Metrics** tab, Leads by default (mentors by override). One page, a date range picker at the top (defaults to the leaderboard season), and filters for role and subteam.

### At the top: four numbers

| Tile | What it shows |
| --- | --- |
| Average turnout | People per meeting, with the change vs the previous period |
| Total hours | Team hours in the range, students and adults split |
| Show-up rate | Present ÷ expected for scheduled meetings (away notices excluded from expected) |
| Fixes | Time-fix requests filed and auto-closed sessions, a health check on whether check-in is working |

### Heatmaps

- **Day × hour heatmap.** Rows are Monday to Sunday, columns are hours (e.g. 8 AM to 10 PM), each cell is the average number of people in the shop during that hour. This is the "nobody comes Saturday mornings" chart. Hover shows the number and how many meetings fed it. Toggle between average people, total hours, and **planned absences** from away notices.
- **Calendar heatmap.** One square per day across the season, shaded by headcount, like a GitHub contribution graph. Shows build-season ramp-up and holiday dips at a glance.
- **Arrival and departure curves.** For a chosen weekday, when people arrive and leave relative to the scheduled start and end. Shows if a 3:30 start really starts at 4:10.

### Tables and trends

- **Weekly trend:** hours per week, students vs adults, as a line chart with the Calendar's meeting count underneath.
- **Meeting by meeting:** each scheduled Calendar meeting with expected, present, away, online, late, and average stay. Click a meeting to see the names.
- **People:** every member with total hours, meetings attended, show-up rate, average stay, last seen, and a sparkline. Sortable; a "Not seen in 14+ days" filter helps mentors check in on quiet students.
- **By subteam:** hours and turnout per subteam, useful for balancing mentor coverage.
- **CSV export** of sessions and of the people table (same pattern as the Training progress CSV), for award submissions and grant reports.

### Privacy

Individual history (exact times, who checked whom in, fix reasons) is visible only to Leads and to whoever has the metrics permission. Students see their own history and the shared leaderboard and live list, nothing about other people's patterns.

## v2: What did you work on?

When a student taps **Check out** (on the portal or the kiosk scan page), a short sheet slides up before the check-out is saved:

- **"What did you work on today?"** One line of text, with quick chips for the subteam's common tasks ("CAD", "Wiring", "Programming", "Outreach") that a Lead can edit.
- **Add a photo** (camera or library), up to 3 photos, resized in the browser to ~1600 px before upload to a private attendance Storage bucket.
- **Skip** is always available in v2's default mode. A Lead setting can make the note required for students (photo stays optional).

Where it shows up:

- On the session in "My hours" and in the Lead's People view.
- A **Shop log** feed (Attendance → Log): a day-by-day timeline of notes and photos, filterable by subteam. Great raw material for the engineering notebook, Impact award essay, and social media.
- Photos are team-only by default. A per-photo "OK to share publicly" toggle (off by default) lets media mentors pull them into Documentation or the public site later.
- Mentors can react with a quick emoji or "Nice work" on a log entry, which notifies the student.

Data: a session gets a `note` text column and an `att_session_photos` table (session_id, path, width, height, public_ok). No other change to v1.

## Permissions, admin and settings

Same model as Finances, Purchases and Training: role defaults plus per-person overrides set by a Lead in Attendance → Admin, enforced in RLS through an `att_can(perm)` helper. Team Admins pass every check. Unlike Finances and Purchases there is no `open_app` gate: everyone can open Attendance.

| Permission | Lead | Mentor | Captain / Sub-Team Lead | Student | Parent / Volunteer |
| --- | --- | --- | --- | --- | --- |
| Check in/out self, see live list and leaderboards | Yes | Yes | Yes | Yes | Yes |
| Request time fixes, post away notices | Yes | Yes | Yes | Yes | Yes |
| Hide self from leaderboard | Yes | Yes | No | No | Yes |
| Approve time fixes | Yes | Yes | Override (own subteam) | No | No |
| Check others in/out by hand | Yes | Yes | Override | No | No |
| Run kiosks (create, pair, pause) | Yes | Yes | No | No | No |
| See others' history and away-notice notes | Everyone | Own subteams' students | Override (own subteam) | Self | Linked student |
| Metrics, heatmaps, CSV | Yes | Override | No | No | No |
| Edit any session, exclude from leaderboard | Yes | No | No | No | No |
| Admin (settings, permission grid, revoke kiosks) | Yes | No | No | No | No |

### Admin tab (/portal/attendance/admin)

- **Permissions:** the same PermGrids component the other apps use (role defaults + per-person overrides).
- **Kiosks:** list, last seen, pair new, rename, pause, revoke.
- **Settings** (/portal/attendance/admin/settings):
  - Leaderboard season: start date, optional end date, season name; past seasons list.
  - Check-in rules: require a kiosk scan for students (off/on), count online sessions (full / half / no).
  - Auto-close: max session length when no meeting overlaps (default 4 h), nightly close time.
  - Fixes: how far back (14 days), max session (12 h), auto-approve threshold (off).
  - Kiosk: QR rotation (30 s), mentor PIN for Check everyone out, show photos vs avatars, Find my name search (Off / On / On with PIN, per kiosk override, only while a mentor is checked in).
  - v2: note required for students (off), quick-task chips per subteam.
  - Nudges: "missed 3 meetings with no notice" alert (off).

## Data model

v1 is one migration, `0029_attendance.sql` (next free number; 0028 is taken by the job schedule work), v2 a second. All tables prefixed `att_`, RLS on every table through `att_can()`. Times are `timestamptz`; day and hour buckets for heatmaps use America/Chicago.

| Table | Key columns | Notes |
| --- | --- | --- |
| att_sessions | id, member_id, started_at, ended_at (null = on deck), source (app / kiosk / kiosk_search / mentor / fix / badge), kiosk_id, online bool, auto_closed bool, excluded bool, created_by, updated_at | Partial unique index: one open session per member. Realtime enabled. |
| att_session_log | id, session_id, action, old_started_at, old_ended_at, new_*, actor_id, reason, at | Audit trail for every edit, fix and auto-close |
| att_fix_requests | id, member_id, session_id (null = add missing), kind (in / out / missing), want_started_at, want_ended_at, reason, status (pending / approved / declined), decided_by, decided_at, decision_note | Approve runs `att_apply_fix()` (security definer) that edits the session and writes the log |
| att_away | id, member_id, event_id (Calendar) or date_from/date_to, kind (away / late / early / online), at_time, note, repeat_rule, created_at | Away notices; joined to Calendar events for expected counts |
| att_kiosks | id, name, secret (hashed), location_id, paused, created_by, last_seen_at, revoked_at | QR codes are HMACs of (kiosk secret, 30 s window) checked by `/api/attendance/here` |
| att_seasons | id, name, starts_on, ends_on | Leaderboard windows; the current one drives the default range everywhere |
| att_settings | single row jsonb | Rules listed under Settings |
| att_prefs | member_id, hide_from_board, badge_code, kiosk_pin_hash | Leaderboard opt-out; personal badge code for v1.1 scanning |
| att_perm_defaults / att_perm_overrides | role_key, perm, allowed / member_id, perm, allowed | Same shape as trn_ and fin_ tables |

Views and functions:

- `att_on_deck` view: open sessions joined to name, avatar, subteam (what the live list and kiosk read; first name + last initial only for the kiosk).
- `att_board(season_id, board)` returns ranked rows, filtering out hidden adults and excluded sessions.
- `att_heatmap(from, to, filters)` returns weekday × hour averages, computed with `generate_series` over sessions in SQL so the page stays fast.
- `att_autoclose()` called by the existing `/api/calendar/cron` (same nightly cron Training uses for due alerts).
- Kiosks read data with their own scoped Supabase token (read-only: on-deck view and name list). The scan and Find my name check-in routes run with the service role after checking the kiosk cookie and the rotating code or PIN, never with a user session.

## Interactions with other apps

| App | How Attendance connects |
| --- | --- |
| Calendar | Meetings give the default times for fixes, the auto-close time, and the "expected" count. Away notices attach to meetings and show on the event. Kiosk header shows today's meeting. Event popover gets "Can't make it?" |
| Profile | Attendance card (season hours, rank, streak). Leaderboard opt-out switch and personal badge code live here. New alert kinds in Profile → Notifications: fix decided, forgot to check out, new fix to approve (approvers), missed meetings nudge. |
| Crew Roster | Optional "On deck" dot next to people currently checked in, and season hours column for Leads. |
| Training | Later: sign-off tasks can require being checked in, and Training's "count training time toward hours" open question (default No) becomes a setting here. |
| Outreach | Later: outreach events can log hours into Attendance with source = outreach, on a separate board or counted in. |
| Documentation | v2 shop-log photos marked OK to share appear as a picker source. |
| Portal dashboard | The Attendance tile carries a one-tap Check in / Check out button and the "12 on deck" count. |

## Build phases

| Phase | Contents |
| --- | --- |
| v1 | Check in/out (portal + dashboard tile), On deck live list, My hours, time-fix requests and approval queue, away notices with Calendar hookup, kiosk mode with rotating QR, leaderboards with seasons and adult opt-out, Lead metrics (tiles, day × hour heatmap, calendar heatmap, trend, meeting and people tables, CSV), admin (perms, kiosks, settings), nightly auto-close, notifications. Migration 0029. |
| v1.1 | Personal badge codes (QR + Code 128 on Profile, printable card), kiosk webcam / USB scanner check-in, arrival/departure curves. |
| v2 | What did you work on: note and photos at check-out, Shop log feed, mentor reactions, share-OK flag. |
| Later | Hours goals (e.g. minimum for travel team), streaks and badges via Training badges, Outreach hours, missed-meeting nudges to parents, printable season hours certificate. |

Suggested v1 build order: sessions + home page + live list → fixes → kiosk → away notices + Calendar → leaderboards → metrics → admin polish.

## Layout mockups

Low-fidelity layouts in the portal's Heritage colors (parchment, burgundy, gold). Names and numbers are made up. Dark and Captain's Quarters themes use the same layout with the theme tokens.

### 1. Attendance home

The big Check in / Check out card, On deck now grid with running timers, My hours, and the leaderboard preview.

![Attendance home page mockup](attendance-mockups/home.png)

### 2. Phone: after scanning the kiosk QR

Left: checked out, Check in is the live button. Middle: confirmation. Right: v2 check-out sheet with a note and photo.

![Phone screens after scanning the kiosk](attendance-mockups/phone.png)

### 3. Kiosk screen (TV, 16:9)

Rotating QR and short code on the left, live grid with running timers on the right, online and away counts in the header.

![Kiosk screen mockup with Find my name button](attendance-mockups/kiosk.png)

### 3b. Kiosk: Find my name

First: search with the on-screen keyboard; each result shows whether that person is already in. Second: after tapping a name, the PIN pad (when a Lead requires it) next to the Check in / Check out buttons.

![Kiosk name search](attendance-mockups/kiosk-search.png)

![Kiosk PIN and check-in buttons](attendance-mockups/kiosk-pin.png)

### 4. Time fixes and away notices

Left: the approver's queue with recorded vs requested times and context. Right: the "I'll be away" form.

![Time-fix queue and away notice form](attendance-mockups/fix.png)

### 5. Leaderboards

Two tabs, season picker, your own row pinned.

![Leaderboard mockup](attendance-mockups/board.png)

### 6. Lead metrics

KPI tiles, the day × hour heatmap, and the meeting-by-meeting table.

![Lead metrics with heatmap](attendance-mockups/metrics.png)

## Open questions

Each row has the default this doc assumes. Type your answer in the last column, or leave it blank to accept the default.

| # | Question | Proposed default | Your answer |
| --- | --- | --- | --- |
| 1 | Name: Attendance app with Check in / Check out buttons? | Yes; "On deck" for the live list |  |
| 2 | Can students check in from the portal anywhere, or only by scanning a running kiosk? | Anywhere, tagged by source; Lead switch to require the kiosk for students |  |
| 3 | Kiosk barcode: drop the on-screen barcode in favor of personal badge codes scanned by the kiosk? | Yes, badge codes in v1.1; kiosk shows QR + short typed code |  |
| 4 | Who approves time fixes? | Leads and mentors; Captains/Sub-Team Leads by override for their subteam |  |
| 5 | Forgotten check-out: close at the meeting's end, or else after how long? | Meeting end if one overlaps, else 4 hours; flagged so they can fix it |  |
| 6 | How far back can a fix be requested? | 14 days |  |
| 7 | Who is on the second leaderboard? | Mentors, Leads, parents and volunteers who log hours ("Mentors & volunteers"), all able to opt out |  |
| 8 | Do online sessions count toward hours and the leaderboard? | Yes, full time; Lead setting for half or none |  |
| 9 | Do away notices need approval, and who sees the note? | No approval; note visible to mentors and Leads only |  |
| 10 | Should Captains/Sub-Team Leads count as students on the board? | Yes, student board, no opt-out |  |
| 11 | Kiosk: photos or avatars on tiles? | Profile photo if set, else avatar |  |
| 12 | Can parents see their linked student's hours? | Yes, read-only totals and history (not fix notes) |  |
| 13 | Missed-meetings nudge (3 in a row, no notice)? | Built in v1 but off by default |  |
| 14 | v2 check-out note: optional or required for students? | Optional (Skip button); Lead switch to require |  |
| 15 | Should Training time or Outreach events count as attendance hours? | Not in v1; Outreach and training count toward total hours but under those categories. Later may add more categories |  |
| 16 | Kiosk name search: default setting, and should it need a PIN? | On with PIN, and only while a mentor is checked in; Leads can switch to On (no PIN) or Off (only QR code for clock-in) |  |
