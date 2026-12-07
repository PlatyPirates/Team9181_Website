# Training app setup (v1)

1. `npm install` (adds the Tiptap editor packages and highlight.js).
2. In Supabase → SQL editor, run `supabase/migrations/0025_training.sql` (after 0024). It creates the `trn_*` tables,
   the permission grid, and the private Storage bucket `training`. Safe to run twice.
3. No new environment variables.

## Who can do what (defaults, change them in Training → Permissions)

| Role | Take | Write drafts | Publish | See progress |
| --- | --- | --- | --- | --- |
| Lead / Team Admin | yes | any area | any area | everyone |
| Finance Lead | yes | Business | Business | Business modules |
| Mentor with an area | yes | their area | their area | their area + their subteams |
| Mentor without an area | yes | after a Lead adds an area | same | their subteams |
| Captain / Sub-Team Lead | yes | their subteams' areas (drafts go to review) | no | their subteams |
| Student | yes | no | no | own |
| Parent | no | no | no | linked students |

Areas: Programming, Mechanical, Build, Business, Media, Drive Team (from `lib/roles.ts`), plus General and Safety.
Give someone an extra area in Training → Areas (e.g. Safety for the shop mentor).

## Try it

1. As a Lead: Training → Write → New module. Add sections and blocks; it autosaves.
2. Preview as student, then Publish.
3. As a student: Training → Catalog → open it. Each section counts once it's open a few seconds and scrolled to the end.

# Training app v2 setup

1. In Supabase → SQL editor, run `supabase/migrations/0026_training_v2.sql` (after 0025). Safe to run twice.
   Run it **before** deploying the v2 code: the new pages read columns and functions it adds.
2. Optional env var `TRAINING_FROM_EMAIL` for alert emails (falls back to `RECRUITING_FROM_EMAIL`).
3. Due-soon / overdue alerts ride on the existing calendar cron (`/api/calendar/cron`, every 10 minutes);
   they go out once a day between 4 and 9 PM Chicago time. Nothing new to schedule.

## What's new

- **Blocks:** Check (one ungraded question), Quiz (graded or practice; single, pick-all, true/false and short
  answer; "Ask N questions each try" draws from a bigger pool and favors ones missed last time, so retries
  mix in new questions), Hands-on task (instructions + optional or required photo).
- Answer keys never reach learners: the player reads content through `trn_module_content()` (keys stripped),
  and quizzes are graded in the database. Learners can no longer read `trn_module_versions` directly.
- A module completes when every section is viewed, every graded quiz is passed and every hands-on task is
  signed off. "Waiting for sign-off" shows when only sign-offs are left.
- **Sign-off** tab: queue of hands-on requests in your areas or subteams, with the photo; sign off, send back
  with a note, or bulk sign off. From a learner's Progress page you can also sign off something they showed
  you in person.
- **Tracks** tab (publishers): ordered paths of modules, step-by-step or any order; shown at the top of the Catalog.
- **Assign** tab: give a module or track to one person, a subteam, a group (all students, new students,
  Captains + Sub-Team Leads, mentors) or everyone, Required or Recommended, with an optional due date.
  People who join later get at least two weeks. Captains / Sub-Team Leads can assign to their own subteam only.
- **Alerts** (email + phone push, switch them on the Training home under My alerts): new assignment,
  due soon (3 days) and overdue (then weekly), task signed off / sent back, sign-off requests (push only)
  and review requests to publishers.

## New permissions (defaults)

| Permission | Roles |
| --- | --- |
| Sign off | Mentor, Business mentor, Finance Lead, Lead (Team Admin always) |
| Assign | the same, plus Captains / Sub-Team Leads |

## Try it

1. As a mentor: add a Quiz and a Hands-on task to a module, Preview as student, Publish.
2. As a student: take the quiz (fail once to see the new questions mixed in), ask for sign-off on the task.
3. As the mentor: Training → Sign-off → Sign off. The student's module turns Completed.
4. Training → Assign → assign it to the Programming subteam with a due date.

---

# v3: badges, calendar, exports, shared sections

## Setup

1. Run `supabase/migrations/0027_training_v3.sql` in the Supabase SQL editor, **after 0026** and **before**
   deploying the v3 code. Safe to run twice. It also awards badges to anyone who already finished a track
   that you later give a badge to.
2. Nothing new to schedule: badge alerts go out on every run of `/api/calendar/cron`; the daily overdue
   digest for assigners goes out with the due-soon alerts (4 to 9 PM Chicago).

## What's new

- **Badges** tab (Leads, or anyone with the new Badges permission): make badges (icon, color, optional
  "valid for N days"), award or remove one by hand with a note. Give a track a badge in the track editor;
  finishing the track awards it. When a badge is expired or within 30 days of expiring, the track page shows
  **Renew**, which resets that track's modules for the learner so they redo them.
- Badges show on the Training home (My badges), on Profile (new Training card: badges, modules and tracks
  done, what they're working on), on Crew Roster cards (icons) and the Roster has a **badge filter**.
- **Quiz tries:** graded quizzes can limit tries (1 to 10). Out of tries, the learner asks a mentor, who resets
  it from the learner's Progress page.
- **Shared section** block: show a section of another published module in place (e.g. one safety intro in
  every tool module). Edits to the original show up everywhere. Quizzes and tasks inside it aren't shown.
- **Calendar:** your assignment due dates appear on your calendar; an event can list "Training to do first"
  (people who can assign or publish link modules from the event panel).
- **Progress → Download CSV** (whatever you can see), plus a per-module CSV on a module's Learners page.
- Catalog **Assigned to me** filter; dashboard tile shows "2 assigned · 1 due soon".
- Publishing a new version can **tell people who already finished it**.
- Parents can turn on copies of their student's new assignments and badges (Training → Progress).
- People who assign get one daily digest of overdue assignments.

## New permission (default)

| Permission | Roles |
| --- | --- |
| Badges | Lead (Team Admin always) |

## Not built (the doc's "Later" row, yours to pick)

Module comments/questions, uploaded video, Attendance hours link, Inventory "training needed", module
templates and import/export. (The embed-module block from that row is built, as Shared section.)
