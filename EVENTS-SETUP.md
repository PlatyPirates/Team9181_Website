# Team Events setup

Team Events replaces the Service / Outreach placeholder (`/portal/outreach` now redirects to `/portal/events`).
Design doc: `design_Docs/Team Events App Design.md`.

## 1. Database

Run `supabase/migrations/0050_team_events.sql` in the Supabase SQL editor (after 0049). It is safe to run twice.

It adds the `evt_*` tables, functions and policies, two columns on `notification_prefs` (`evt_email`, `evt_push`),
`team_event_id` and `hour_type` on `att_sessions` (session kind `event`), and replaces `att_board` so the
Attendance / Hours board can show hours by type.

## 2. Google Drive (photos and videos)

Uploads go from the browser straight into the team's **Team 9181 Shared drive**, so they never pass through Vercel.
It reuses the Google OAuth client the Calendar already uses (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `CALENDAR_ENC_KEY`).

In Google Cloud Console, on the same project:

1. Search for **Google Drive API** and click **Enable**.
2. **Google Auth Platform → Data Access → Add or remove scopes**: add `https://www.googleapis.com/auth/drive`
   (full Drive, so uploads can go into the team's existing folders). It's a restricted scope: the account that
   connects sees an "unverified app" screen once (Advanced → Go to …). Only the team account connects, so the user cap doesn't matter.
3. **Clients → the Web client → Authorized redirect URIs**: add, for every host you use,
   - `https://www.team9181.org/api/events/drive/callback`
   - your dev preview URL + `/api/events/drive/callback`
   - `http://localhost:3000/api/events/drive/callback`

Then in the portal: **Team Events → Settings → Connect Google Drive**, signing in with a team Google account that is a
**Content manager** (or Manager) of the Team 9181 Shared drive. Then, under **Where uploads go**:

- Pick the base folder, e.g. `Team 9181 / 06 Photos & Video`.
- Set the subfolder pattern (default `{season} Season/{title}` → `2027 Season/Mock Kick-Off`). `{season}` is the FRC season:
  August–December events count toward next year. Existing folders with the same name are reused.
- Optionally give an event type its own folder (e.g. Outreach → `06 Photos & Video/Outreach Photos`, pattern `{year} Outreach/{title}`).

Organizers can also choose any folder for their own event on the event page (Photos and videos → Choose a folder).

## 3. Optional

- `EVENTS_FROM_EMAIL`: sender for Team Events emails. Falls back to `RECRUITING_FROM_EMAIL`.
- Reminders (day before, 2 hours before), short-shift alerts and wrap-up nudges run with the existing background schedule
  (Admin → background jobs). Nothing new to schedule.

## 4. Who can do what (defaults, change in Team Events → Permissions)

| Role | Default |
|---|---|
| Students, Sub-Team Leads | Sign up, pitch events |
| Team Captains, mentors | Also create events, approve pitches, check people in, see private details, mark media OK to share, whole Impact log |
| Parents | Sign up and OK their own students |
| Leads | Everything, including editing any event, reopening Done events, CSV export, settings and permissions |

Organizers can always run their own events.

## 5. Sign-up lists and food orders (migration 0052)

Run `supabase/migrations/0052_team_event_lists.sql` after 0050 (safe to run twice).

- Organizers add lists on the event's **Edit** page (presets: Potluck, Games, Competition food, or blank).
- A slot marked **Takes food orders** is run by whoever signs up for it (or an organizer): they set when orders open and
  close. Everyone going gets a heads-up when orders open, and a banner on the portal home screen until they order.
- A list marked for guests shows on the event's **guest link** (`/e/<token>`, made on the Edit page). People without a
  portal account sign up by typing their name; they can change only what they added from the same browser.
  "New link" stops the old one working. The link only works while the event is open for sign-up.

## 6. Prep docs (migration 0053)

Run `supabase/migrations/0053_team_event_prep.sql` after 0050 (safe to run twice). Google Drive must be connected (section 2).

- Organizers add prep docs in the **Prep docs** box on the event page: a new Brainstorm, Research, Timeline, Budget,
  Slides, Media folder or blank Doc/Sheet (made in a `Prep` folder inside the event's Drive folder), a link to a file
  they already have, or a **copy** of a doc from a past event (same event type listed first).
- Each doc has **who can see it**: everyone who can see the event, people signed up, people the organizer picks,
  mentors (optionally with parents), or Leads only. Organizers and Leads always see every doc.
- The app shares the Drive file with exactly those people (view only, or edit if "They can edit it too" is on;
  organizers always edit). It uses the Google email from the person's Calendar connection if they have one, otherwise
  their portal login email. Google sends no email. People whose email has no Google account show up as a warning on the
  doc. Changes in sign-ups and organizers are shared on the next background run.
- The app only removes access it gave. Members of the Team 9181 Shared drive can open everything in it no matter what.

## 7. Closing out an event (migration 0060)

Run `supabase/migrations/0060_event_closeout.sql` after 0053 (safe to run twice). Run it before deploying the code.

The **Wrap-up** page (event page → Wrap-up, once the event has started) has everything for after the event:

- **Crew hours.** With check-ins, an organizer marks the crew list Done. If people forgot to check in or out, a **Lead**
  (anyone with "Edit any event") ticks who was there, sets hours per person or for everyone, picks what the hours count
  as, says why, and saves. That marks the event Done. It also works later, on an event that is already Done.
  Every change is kept with the Lead's name and reason, on the Wrap-up page and in the Attendance change log.
- **Count these hours as.** Service, Outreach and Competition go to those totals. **Social** counts in a person's total
  hours only (shown as "Other" on the Hours board). **Not counted** just records who came. Social events have no hour
  type of their own, so their hours only count when a Lead picks one here.
- **Photos and videos.** Same uploader as the event page, into the event's Drive folder.
- **Write-ups and files.** A new write-up, lessons learned or slides (made in a `Wrap-up` folder in the event's Drive
  folder), or a link to a news story, video or file. Who can see each one works like prep docs.
