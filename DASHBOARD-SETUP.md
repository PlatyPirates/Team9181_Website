# My Dashboard and Team Dashboard setup

1. In Supabase → SQL editor, run `supabase/migrations/0097_dashboard.sql` (after 0096) **before** the code goes live.
   Safe to run twice. If 0085 or 0092 is ever run again, run 0097 again after it.
   Then run `0098_dashboard_live.sql` (competition, polls, shout-outs, countdowns, TV, weather). Also safe to run twice.
   If 0097 is ever run again, run 0098 again after it.
   Then run `0111_past_polls.sql` (past polls, the vote bar, poll reminders), after 0106. If 0098 or 0106 is ever run again, run 0111 again after it.
   Then run `0112_poll_groups.sql` (polls for certain groups or people). If 0098, 0106 or 0111 is ever run again, run 0112 again last.
   Then run `0119_dashboard_orders.sql` ("Orders to receive" widget, and "Waiting on you" counts only purchases to approve). If 0097 or 0098 is ever run again, run 0119 again after it.
   Then run `0129_poll_edits.sql` (changing a poll after it started). If 0098, 0106, 0111 or 0112 is ever run again, run 0129 again, then 0130.
   Then run `0130_poll_pictures.sql` (pictures, dates and layouts for polls), **before** the code goes live, or new polls won't save right. If 0098, 0106, 0111, 0112, 0124 or 0129 is ever run again, run 0130 again last.
2. No new packages and no new environment variables. Phone alerts use ntfy and email uses Resend, as in the other apps.
3. Commit and push. Open the portal and click the left edge, or swipe right on a phone.

## Who can do what (defaults, change them in Settings → Permissions → Dashboards)

| Role | Own dashboard | See the Team Dashboard | Share widgets they made | Edit and publish the team page |
| --- | --- | --- | --- | --- |
| Lead, Finance Lead, Team Admin | yes | yes | yes | yes |
| Mentor, Business Mentor | yes | yes | yes | yes |
| Team Captain | yes | yes | yes | yes |
| Sub-Team Lead | yes | yes | yes | no |
| Student | yes | yes | yes | no |
| Parent only | yes | yes | no | no |

A widget only shows what the person looking at it may already see in that app. The Team Dashboard says so in Edit,
for example when a money graph won't show for students.

## Competition, TV, polls and the rest (0098)

- **Event day page.** The Team Dashboard has two sides, Every day and Event day. During the current event in Competition
  it opens on Event day by itself. Editors can change that side, or turn the switch off, in Edit.
- **Next match** uses Nexus when the event has a Nexus code, and our own estimates (marked ~) when it doesn't. Its phone alert
  needs Nexus: it goes out when Nexus queues us, through the webhook or while someone has a match page open.
- **Scores** come from The Blue Alliance, checked at most every 2 minutes, while someone has a dashboard or Competition open.
- **TV.** Team Dashboard → TV. Open `/team-tv` on a signed-in screen, or press Add a TV and type the code on the TV.
  TVs never show money, anyone's personal data, or our scouting numbers on other teams.
- **Polls.** Anyone who can edit the team page can start one. Results show after you vote. Needs `0111_past_polls.sql` for the next four:
  - **Past polls**, in the polls widget, keeps every closed poll with its final results, for everyone who can see the team page. Names show only if the poll said so.
  - **For certain groups or people** (0112): only they see it, get asked and get the alerts. Whoever started it and Leads can look too. Never on a TV.
    The groups are roles, Drive Team and subteams, as set on each member's account.
  - **Edit** (0129) changes the question and the answers: reword, add, remove, move. Votes stay with their answer. Removing an answer takes its votes off,
    after asking, and tells the people who picked it. The poll says "Edited"; pressing that shows the latest change. Once a poll has closed, only Leads can edit it.
  - **Pictures and dates** (0130): an answer can have a picture, a date with or without a time, or both. Pictures are shrunk on the device and kept in
    Google Drive like other uploads (folder "Quick polls" in the private folder). They go to Drive's trash when a Lead deletes the poll.
  - **Layouts** (0130): list, tiles, big pictures or small buttons. Each poll has its own, in New poll and Edit (automatic: tiles when there's a picture or a date).
    The Quick poll widget's settings can show them all one way instead. Changing only the layout doesn't mark a poll as edited.
  - **Edit history**, for Leads: every version, who changed it and when, with a Put back button. It shows vote totals, never who voted for what.
  - Only Leads can delete a poll. Editors can close one and open it again for 2 days.
  - A bar on the portal home and the dashboards asks people to vote until they do, or the poll closes.
  - With a closing time, people who haven't voted get a phone message before it closes (1 hour unless you pick another time). The database looks every 5 minutes.
- **Shout-outs.** Anyone who can see the team page can post, 10 a day. The giver, the person thanked and editors can take one down.
- **Countdowns.** Tick "Add a countdown" on a calendar event. The Season countdown widget shows every one you can see.
  A personal event's countdown is only on your own dashboard.
- **How countdowns and timers look.** Edit → the settings button on a Countdown, Timer or Season countdown. Pick the units (months to
  seconds, one or several), how the numbers are written, the font, both sizes, the place in the widget, and where the name goes.
  For a wide widget: name on the left, "Hide the title bar" on. They sit in the middle as one group, with sliders for the space around and between them. No migration needed.
- **Weather and drive.** An editor types the shop's address in the widget's settings. The event needs a street address or a city
  and state. The address goes to the US Census geocoder, Open-Meteo (weather) and the OpenStreetMap routing server (drive).
  No keys needed. Personal calendar events are never sent. Drive times don't include traffic; the widget links to directions that do.

## Alerts

- A running timer or a countdown is handed to ntfy ahead of time, so it buzzes on time with the portal closed.
  Pausing or resetting takes it back. ntfy holds messages for up to 3 days; later ones are handed over by the background job.
- Number alerts ("batteries ready below 4") are looked at when the background job runs (30 minutes unless a Lead changed it).
- Team alerts reach members who left them on in Settings → My Notifications → Dashboards → More.

## Try it

1. As a student: Edit, drag a widget by its bar, pull its corner, add a Graph, press Done, reload.
2. Change S / M / L. Phones start on Small, computers on Medium; each device type keeps its own size and layout.
3. As a captain: Team → Edit → add an Announcement marked important → Publish.
4. On a real phone: start a one-minute timer with "Alert my phone" on, lock the phone, and wait.
5. As a captain: Team → Every day → New poll, then vote as a student.
6. Edit an event in the Calendar, tick "Add a countdown", and look at the Season countdown.
7. Pair a TV at `/team-tv`, then remove it.
