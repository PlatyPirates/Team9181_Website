# Team Events App: Design Doc

Dec 17, 2026 · @SirFelix

> Source of truth: the Claude Doc at https://claude.ai/artifact/Te1uXjubq9nTdKZLSohNAm (exported 2026-12-17).

## Summary

Team Events replaces the Service / Outreach placeholder with one portal app for everything the team signs up for outside a normal meeting: service, outreach, competitions, and parties. The Calendar still owns *when and where*; Team Events owns *who’s going, what they’ll do, and what came of it*. Every team event is a Calendar event with a sign-up sheet and a wrap-up attached, so nothing is scheduled twice.

v1 ships the event page, sign-ups with shifts and roles, parent permission, day-of check-in that logs hours into Attendance, a short wrap-up (people reached, photos, reflections), and a season Impact log with CSV export for awards and grant reports. Competition travel and party extras come in v1.1.

**Goals**

- Signing up takes one tap, and everyone can see who else is going.
- Organizers know who’s coming, in which shift and role, and who still needs a parent OK.
- Service and outreach hours land in Attendance automatically, under their own category.
- Each event ends with numbers and photos the team can reuse in Impact Award essays, Dean’s List write-ups, and grant reports, without anyone rebuilding them in a spreadsheet later.
- Students can pitch an event, and a mentor or Lead approves it.

**Not goals (v1)**

- Replacing the Calendar. Normal meetings, build nights, plain RSVPs and the public calendar stay there.
- Scouting and match data (the Scouting app).
- Collecting money. Fees for a competition trip go through Finances; Team Events only links to them.
- Public sign-up for people outside the team.

### Name

The app and tile are called **Team Events** (tag EVT), with four built-in types: **Service, Outreach, Competition, and Social**. To keep it apart from the Calendar, the app’s pages always say “team event” for one of its own events, and the button on a Calendar event reads “Open in Team Events.” Only events with a sign-up sheet appear in Team Events; regular meetings never do.

Pirate flavor, optional: the sign-up list is titled **Crew list** (“8 on the crew list, 2 open spots”), and the Impact log is the **Ship’s log**. Buttons stay plain words.

## Who does what

| Who | What they do in Team Events |
| --- | --- |
| Student | Browse upcoming team events, sign up or join a waitlist, pick a shift and role, check in on the day, write a reflection, upload photos, pitch a new event. |
| Sub-Team Lead | Same as a student. By override: organize team events (run the crew list, check people in, fill in the wrap-up). |
| Mentor/ Captain | Same as above, plus create and organize team events, approve student pitches, check people in, approve hours, see who still needs a parent OK. |
| Lead | Everything mentors do, plus edit any team event, see the Impact log for the season, export CSV, manage types, settings and permissions. |
| Parent | Sign their linked student up or out, give the permission OK for an event, sign up themselves as a driver or volunteer, see the student’s events and hours. |
| Organizer (per event) | Whoever creates a team event, plus anyone they add. Runs that one event: shifts, roles, crew list, check-in, wrap-up. Doesn’t need any app-wide permission. |

## Team Events and the Calendar

Creating a team event creates its Calendar event (or adds a sign-up sheet to an existing one), and editing the time or place in either app updates the same row. For a repeating Calendar event, a team event attaches to one date.

### Types

Each type maps to a Calendar category, so the colors match and the public “Upcoming Events” list keeps working. Leads can add types (for example Fundraising or Demo) in Admin.

| Type | Calendar category | Counts hours as | Typical extras |
| --- | --- | --- | --- |
| Service | Outreach (or a new Service category) | Service hours | Shifts, people helped, reflection |
| Outreach | Outreach | Outreach hours | Shifts, roles (booth, demo driver), people reached, photos |
| Competition | Competition | Competition hours | Travel team, permission, rooms, drivers, packing list |
| Social | Social | Not counted | Bring list (potluck), cost per person, plus-ones |

### Lifecycle

1. **Pitch** (optional): a student fills in the basics and sends it for approval. A mentor or Lead approves, edits, or declines it with a note. An approved pitch becomes a Draft owned by the student plus the approver.
2. **Draft**: organizers set shifts, roles, capacity and permission rules. Hidden from students.
3. **Open**: shows in the Team Events list and on the Calendar event; people sign up.
4. **Closed**: sign-ups stop (on a set date or by hand). Organizers can still add people.
5. **Day of**: check-in opens for the event’s time window.
6. **Wrap-up**: after the end time, organizers fill in the outcome; members add reflections and photos. A reminder goes out after 2 days if it’s empty.
7. **Done**: locked into the Impact log. Leads can reopen it.

At any point before Done, an organizer can **Cancel** it. Everyone signed up gets a notice, and the Calendar event is marked cancelled, not deleted.

## Signing up

### The Team Events home page (/portal/events)

- **Upcoming:** cards for open events, soonest first, filterable by type. Each card shows date, place, type color, spots left, and a one-tap **Sign up** (or **Join waitlist** when full).
- **Mine:** what I’m signed up for, what needs my action (parent OK missing, reflection due), and my season hours by type.
- **Pitch an event** button for students; **+ New team event** for organizers.
- **Past:** finished events with their wrap-up, searchable. This is also the entry point to the Impact log.

### Shifts and roles

An event can be one block of time, or split into **shifts** (“9 to 11”, “11 to 1”), each with its own capacity. It can also have **roles** with their own capacity (“Robot driver: 2”, “Booth: 4”, “Photographer: 1”). Signing up means picking a shift and, if the event has roles, a role. One person can take several shifts.

Roles can be limited to people with a Training badge (for example, only people with the Robot Driver badge can sign up as robot driver), and the sign-up button explains why when it’s greyed out.

### Capacity and waitlist

- When a shift or role is full, new sign-ups go on its waitlist in order.
- When someone drops, the first person on the waitlist is moved in and notified. Within 24 hours of the start, the organizer is asked instead, so nobody gets surprised the night before.
- Organizers can add or remove anyone, over capacity if they want, and reorder the waitlist.
- Optional minimum per shift: the organizer is alerted 3 days out if a shift is short.

### Who can sign up

Per event: everyone, students only, a subteam, a Calendar group (for example Travel Team), or invite-only. Mentors and parents can sign up as **adult helpers** (drivers, chaperones), counted separately from student spots. An organizer can set a minimum adult-to-student ratio, and the crew list shows a warning when it isn’t met.

### Parent permission

An event can require a parent OK for students under 18. The student signs up, and each linked parent gets a notice with **OK** and **Not this time** buttons (also on their portal home). The crew list shows a badge for anyone still waiting. Organizers choose whether a student without an OK can still check in (default: no, with a mentor override at the door).

The team-wide parental permission already in Profile covers ordinary events; this per-event OK is only for the ones flagged as needing it, like overnight competitions.

### Media consent

The crew list and check-in screens mark anyone without media consent in Profile, so the photographer knows who to leave out of photos.

### Reminders

Signed-up members get a reminder the day before and 2 hours before (using the same alert settings as Calendar in Profile → Notifications), plus notices when they move off the waitlist, when the event changes time or place, and when it’s cancelled.

## On the day: check-in and hours

Presence at a team event is recorded the same way as a shop meeting, through Attendance, so hours live in one place. The difference is that the organizer, not a fixed kiosk, runs check-in.

### Checking in

- **Crew list mode** (default): the organizer opens the event on a phone and taps names as people arrive. Works with no signal once loaded, and syncs when it’s back.
- **Event QR**: the organizer taps **Show check-in code**, and the phone shows the same rotating QR the shop kiosk uses, scoped to this event. Members scan it and tap **Check in**. Useful at big events where the organizer is busy.
- **Walk-ups**: someone who didn’t sign up can be added at the door; they’re added to the crew list as a walk-up.
- A member can’t check themselves in from the portal without the QR, so hours can’t be claimed from home.

### Checking out and hours

- Checking out works the same way (tap or scan). Anyone still checked in is closed at the end of their last shift, flagged so they can fix it.
- Each check-in becomes an Attendance session tagged with the event and its hour type (Service, Outreach, Competition). Social events don’t create hours.
- Hours count once the organizer marks the crew list **Done**, which approves every session on it in one step. Changes after that go through the normal Attendance time-fix flow.
- Travel time for competitions: an organizer can add a fixed amount per person (for example 3 h for a trip), off by default.

### No-shows

When the crew list is marked Done, anyone signed up and not checked in is marked **No-show** unless they posted an away notice. Only organizers and Leads see no-shows; Leads see a count per member on the Impact log so they can follow up.

## After: wrap-up and the Impact log

### Wrap-up (organizer, about 2 minutes)

A short form on the event page after it ends. Every field is optional except the crew list being marked Done.

- **People reached** (outreach) or **people helped** (service): a number, with an “estimate” tick.
- **Audience:** pick any of K-5, middle school, high school, adults, families, community groups, industry, government.
- **What we did:** 1 to 3 sentences.
- **Highlights and lessons:** free text, private to mentors and Leads by default.
- **Partners:** organizations involved (free text; v1.1 links to Funders in Grants & Sponsors).
- **Media:** links to social posts or news coverage.

### Reflections (members)

Each checked-in member gets a prompt: “What did you do, and what did you take away?” Optional by default; organizers can require it for service events (it then shows on My events until written). Reflections are visible to the member, their parents, mentors and Leads. A member can tick **OK to quote** so it can be used in award essays.

### Photos and videos

Anyone on the crew list can upload photos and videos to the event, and they go straight into that event’s folder in the team’s Google Drive (Team Events → season → event), not into Supabase. A Lead connects the team Google account once in Settings; the app creates the folders itself and only touches files it created. Uploads go from the phone directly to Google, so big videos don’t pass through the website. Each file has a **share OK** flag that only a mentor or Lead can set, and the upload screen warns when someone on the crew list has no media consent.

### Impact log (/portal/events/impact)

One page per season (seasons follow the Attendance leaderboard season) that adds everything up:

- Totals at the top: events, people reached, member hours by type, unique members who took part.
- A table of every finished event: date, type, title, crew count, hours, people reached, audience, partners, with filters.
- Per-member view: each person’s events and hours by type, for Dean’s List nominations and letters of recommendation. Students and parents see only their own.
- **Export CSV** and **Copy as summary** (a plain-text paragraph per event, ready to paste into an Impact Award essay or a grant report).

The Impact log is visible to mentors and Leads by default; students see the team totals and their own row.

## Extras by type (v1.1)

These panels switch on per event from a type’s defaults, so a simple outreach booth never shows travel fields.

### Competitions

- **Travel team:** the crew list doubles as the travel roster, with a separate “alternates” list.
- **Forms checklist:** per-person ticks for parent OK, medical form, event waiver (FIRST consent), and fee paid. Fee status is read from Finances when the event links a fee schedule; Team Events never takes money itself.
- **Rides:** drivers offer seats; riders pick a car. The organizer sees who has no ride. Driver needs an adult helper sign-up.
- **Rooms:** for overnight trips, the organizer assigns rooms from the crew list (no student self-assignment).
- **Packing list:** a checklist of items, optionally linked to Inventory parts so the pit crew sees bin locations; each item can be assigned to a person.
- **Agenda:** a simple day-by-day schedule (load-in, inspection, matches, awards) shown to the crew on their phones.
- **Emergency sheet:** one printable page with each traveler’s guardian contacts and medical notes from Profile, visible only to the trip’s adult helpers and Leads, and only from 2 days before to 2 days after.

### Social (parties)

- **Bring list:** potluck-style items (“Paper plates”, “Dessert x3”); people claim one when they sign up.
- **Cost per person:** shown on the card, with a link to pay through Finances if a fee is attached.
- **Plus-ones:** allow family members, with a count per sign-up.
- **Dietary notes:** pulled from Profile for the organizer only.

### Service and outreach

- **Hosts:** the outside organization’s contact name and phone for the day, visible to adult helpers.
- **Recurring partners:** “Repeat this event” copies shifts, roles, and partner for next year’s edition, so the Impact log shows the history with that partner.

## Team blog (v1.1)

An ongoing blog compiled from finished team events. Each event’s wrap-up (summary, highlights, chosen photos and videos, quotable reflections) can be turned into a post.

- **Internal blog:** visible to all signed-in members. Posting needs no approval.
- **Public blog:** on the public website. A post goes public only after approval by at least **1 Lead + 1 Mentor**, or **1 Lead + 1 Team Captain**. Only photos and videos marked share OK, of people with media consent, can be in a public post.

## Permissions, admin and settings

Same model as Attendance, Training and Finances: role defaults plus per-person overrides in Team Events → Admin, enforced in RLS through an `evt_can(perm)` helper. Team Admins pass every check. Everyone can open the app; organizers of a single event get full control of that event without any app-wide permission.

| Permission | Lead | Mentor / Captain | Sub-Team Lead | Student | Parent |
| --- | --- | --- | --- | --- | --- |
| See open events, sign up self | Yes | Yes | Yes | Yes | Yes (as helper) |
| Sign up linked student, give parent OK | n/a | If also a parent | n/a | n/a | Yes |
| Pitch an event | Yes | Yes | Yes | Yes | No |
| Create events directly (no pitch) | Yes | Yes | Override | No | No |
| Approve pitches | Yes | Yes | No | No | No |
| Check people in at any event | Yes | Yes | Override | No | No |
| See highlights, no-shows, emergency sheet | Yes | Organizer / helper | No | No | No |
| Impact log: whole team | Yes | Yes | Totals only | Totals + self | Totals + their student |
| Export CSV, edit any event, reopen Done | Yes | No | No | No | No |
| Admin (types, settings, permission grid) | Yes | No | No | No | No |

### Settings (/portal/events/admin/settings)

- Types: name, color, Calendar category, hour type, default panels, reflection required.
- Pitches: who can pitch, who approves, notify whom.
- Waitlist auto-move cut-off (24 h), short-shift alert (3 days), wrap-up reminder (2 days).
- Default check-in method (crew list or QR), no-OK-at-the-door rule.
- Travel time credit for competitions (off).

## Data model

One migration, `0050_team_events.sql` (0049 is the recruit-accounts work). Tables prefixed `evt_`, RLS on all of them.

| Table | Key columns | Notes |
| --- | --- | --- |
| evt\_types | key, name, color, category\_id, hour\_type, defaults jsonb, sort, archived | Seeded with service, outreach, competition, social |
| evt\_events | id, calendar\_event\_id, occ\_start, type\_key, status (pitch / draft / open / closed / done / cancelled), summary, signup\_scope, scope\_ref, needs\_parent\_ok, closes\_at, min\_adult\_ratio, panels jsonb, pitched\_by, approved\_by | One row per Calendar occurrence; time and place read from the Calendar |
| evt\_organizers | event\_id, member\_id | Creator is added automatically |
| evt\_shifts | id, event\_id, label, starts\_at, ends\_at, capacity, min\_needed | Missing shifts = one shift for the whole event |
| evt\_roles | id, event\_id, name, capacity, badge\_id (Training) | Optional |
| evt\_signups | id, event\_id, shift\_id, role\_id, member\_id, kind (member / helper / walkup), status (going / waitlist / dropped / no\_show), wait\_pos, parent\_ok (pending / ok / declined), parent\_ok\_by, plus\_ones, signed\_up\_by | Unique per member and shift |
| evt\_wrapups | event\_id, reached, reached\_estimate, audience text\[\], summary, highlights, partners, media\_links | One row per event |
| evt\_reflections | event\_id, member\_id, body, ok\_to\_quote |  |
| evt\_photos | id, event\_id, path, uploaded\_by, share\_ok, set\_by | Private bucket “events” |
| evt\_items | id, event\_id, kind (bring / pack / form), label, assignee\_id, inv\_part\_id, done | Bring list, packing list, per-person forms (v1.1) |
| evt\_rides, evt\_rooms | event\_id, driver\_id, seats / room, member\_id | v1.1 |
| evt\_perms, evt\_role\_defaults, evt\_perm\_overrides | same shape as att\_ and trn\_ tables |  |
| evt\_settings | single row jsonb |  |

Attendance changes in the same migration: `att_sessions` gets `team_event_id` and `hour_type` (null = shop). Leaderboards and My hours show a type split; the existing totals stay shop-only unless a Lead turns on “count event hours” (see Open questions).

## Other apps

| App | How Team Events connects |
| --- | --- |
| Calendar | Every team event is a Calendar event. The event panel shows spots left and a **Sign up** button, plus “Open in Team Events”. The old Outreach placeholder tile goes away. |
| Attendance | Check-ins create tagged sessions; hours by type on My hours and the Impact log. Away notices count as excused no-shows. The app is renamed Attendance / Hours, and its Leaderboard tab becomes Hours, with a color bar per person splitting their hours by type: shop meetings, tracked hours, service, outreach, competition. |
| Profile | Team Events card (season events and hours by type). Parent OKs, media consent, dietary notes and guardian contacts are read from here. New alert kinds in Notifications. |
| Training | Roles can require a badge. Later: an event can assign a short prep module (“Booth basics”). |
| Finances | A competition or party can link a fee schedule; the forms checklist shows paid status. |
| Inventory | Packing list items can link parts (v1.1). |
| Grants & Sponsors | Impact log CSV and summaries feed grant reports; partners can link to Funders (v1.1). |
| Public site | Unchanged at first: public events already show through the Calendar list. Later: an “Our impact” block on the home page from season totals. |
| Portal home | The Team Events tile shows “2 coming up” and a badge when something needs you (parent OK, reflection). |

## Build phases

| Phase | Contents |
| --- | --- |
| v1 | Types, event page with Calendar link, shifts, roles, sign-up and waitlist, parent OK, reminders, organizer check-in (crew list + QR), Attendance hour types, wrap-up, reflections, photos, Impact log with CSV and summaries, pitches, admin. Migration 0050. |
| v1.1 | Competition panels (forms checklist, rides, rooms, packing list, agenda, emergency sheet), Social panels (bring list, cost, plus-ones), partners linked to Funders, Repeat this event, Team blog (internal + public with approval). |
| Later | Public “Our impact” block, Training prep modules, offline check-in queue polish, award essay helper that pulls quotes and numbers. |

Suggested v1 build order: types + event page + Calendar link → sign-ups and waitlist → parent OK → check-in and Attendance hours → wrap-up and photos → Impact log → pitches and admin.

## Open questions

Each row has the default this doc assumes. Type your answer in the last column, or leave it blank to accept the default.

| # | Question | Proposed default | Your answer |
| --- | --- | --- | --- |
| 1 | Should Service and Outreach be separate types, or one “Service & Outreach” type? | Separate, so award write-ups can tell them apart |  |
| 2 | Do event hours count on the Attendance leaderboard? | No; shown as separate totals by type, Lead switch to count them in. | Change the Leaderboard to Hours and has a color bar breakdown showing the amount of hours from each type including attendance, tracked hours, events, etc. |
| 3 | Can students pitch events? | Yes, approved by any mentor or Lead |  |
| 4 | Can Captains and Sub-Team Leads create events without a pitch? | No by default, by override |  |
| 5 | Waitlist: move people in automatically? | Yes, until 24 h before; then the organizer decides |  |
| 6 | Without a parent OK on a flagged event, can a student still check in? | No, unless a mentor overrides at the door |  |
| 7 | Who confirms event hours? | The organizer or lead, by marking the crew list Done |  |
| 8 | Reflections: required or optional? | Optional, organizer or lead can require per event (default required for Service) |  |
| 9 | Who sees no-shows? | Organizers, mentors, and Leads only with option to have everyone see |  |
| 10 | Competition travel time counts as hours? | Off by default; per-event fixed credit when on |  |
| 11 | Should Social events appear in the Impact log? | Listed, but excluded from hours and reached totals |  |
| 12 | Ship it as v1 first, with competition and party extras in v1.1? | Yes |  |
