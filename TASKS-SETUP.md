# Tasks setup

Tasks replaces the "Coming soon" placeholder at `/portal/tasks`. Design doc: `design_Docs/Tasks App Design.md`.

## 1. Database

Run `supabase/migrations/0066_tasks.sql` in the Supabase SQL editor (after 0065). It is safe to run twice.
Then run `supabase/migrations/0067_tasks_groups.sql` (groups and subtasks), also safe to run twice. Then run `supabase/migrations/0068_tasks_columns.sql` (Notes, Links and added columns, and unticking), also safe to run twice. Then run `supabase/migrations/0069_tasks_delete_boards.sql` (deleting boards for good, and how long delete buttons are held), also safe to run twice. Then run `supabase/migrations/0070_tasks_delete_rules.sql` (who can delete tasks, and people who run one group), also safe to run twice. Then run `supabase/migrations/0071_tasks_restore.sql` (restoring deleted things, and who can delete), also safe to run twice. Then run `supabase/migrations/0072_tasks_projects.sql` (projects that link groups from other boards), also safe to run twice. Then run `supabase/migrations/0073_tasks_more.sql` (templates, repeating tasks, shop TV, links to the other apps, reports), also safe to run twice. Then run `supabase/migrations/0074_tasks_dependencies.sql` (tasks that wait for other tasks), also safe to run twice. If you ever run 0066 again, run 0067 to 0074 again after it.
**Run all of them before the new code goes live**: until then the Tasks pages only show an error.

It adds the `tsk_*` tables and functions, three columns on `notification_prefs` (`tsk_email`, `tsk_push`, `tsk_muted`),
a private `tasks` storage bucket (25 MB a file), and a trigger on `pur_requests` that unblocks tasks when their order arrives.

The five sub-team boards for the season are made the first time someone opens Tasks.

## 2. Optional

- `TASKS_FROM_EMAIL`: sender for Tasks emails. Falls back to `TRAINING_FROM_EMAIL`, then `RECRUITING_FROM_EMAIL`.
- Nothing new to schedule. Due and late reminders run once a day with the existing background schedule, after the hour set
  in Tasks → Admin → Settings (default 4 PM).

### Shop TV

1. In Tasks → Admin → Shop TV, add a screen, pick its boards and get a 6-digit code.
2. On the TV's browser, open `/tv` and type the code. It stays paired until someone removes or re-pairs the screen.

A paired screen can only read the boards picked for it. It shows first names with a last initial, and never boards kept to mentors and Leads.

### GitHub commits on tasks

A commit message that names a task, like `Fix odometry TSK-142`, puts a link to the commit on that task.

1. Make up a long random secret. In Vercel, add it as `GITHUB_WEBHOOK_SECRET` and redeploy.
2. In the robot code repo on GitHub, go to Settings → Webhooks → Add webhook.
3. Payload URL: `https://www.team9181.org/api/tasks/github`. Content type: `application/json`. Secret: the same one. Events: just the push event.

Until the secret is set, that address refuses everything.

### New sub-team, Other boards and New project (0123, 0128)

Run `supabase/migrations/0128_tasks_new_subteam.sql` before the code goes live. It covers 0123 too. Until then, "+ New sub-team" puts the board
under Other boards (or makes a project, if 0123 wasn't run either). If you ever run 0066 or 0123 again, run this one again after it.

- **+ New sub-team**, beside the Sub-teams title on Boards: a board listed under "Sub-teams", or under "Other boards" with that box ticked, for work like safety or outreach. You can change it later in the board's settings. Its groups can be linked to projects. It isn't added to Crew Roster, so people can't be assigned to it there.
- **+ New project**, beside the Projects title: its own tasks plus groups linked from any board.

### Report button (0118)

A "Report" tab sits on the right edge of every portal page, and of the public pages for anyone signed in. What people send becomes
a task on the **Website feedback** board, with their screenshots, the page and their screen size.

1. Run `supabase/migrations/0118_reports.sql` in the Supabase SQL editor. It makes the board.
2. The Team Admin is told about each report. To add or change who is, open the board's ⚙ and edit "People who run it".
3. Visitors who aren't signed in can't send reports until a Lead turns it on: Settings → App settings → Website → Report button.

Only mentors and Leads can open the board. Everyone else sees their own reports, and how they're going, under Report → My reports.
Visitors can send 5 an hour each, and 50 a day altogether.

## 3. When alerts go out

| Alert | Who | When |
|---|---|---|
| Given a task, a comment or @mention, unblocked, ready to check or sent back | The people on the task, or who run the board | Right away |
| Need help | The board's Sub-Team Leads and mentors, and anyone added under the board's ⚙ | Right away |
| Due tomorrow | People on the task | The afternoon before |
| Late | People on the task | 1 and 3 days late, then weekly |
| Late, to the people who run the board | See above | 3 days late (setting), then weekly |
| Website report | The people picked to run the Website feedback board | Right away |
| New suggestion | People who run the board | Off until someone turns it on |

Everyone picks their own under My tasks → My alerts.

## 4. Who can do what (defaults, change in Tasks → Admin → Permissions)

| Role | Default |
|---|---|
| Students | See boards, suggest tasks, pick up Ready ones, move their own tasks |
| Sub-Team Leads | Also run their own sub-teams' boards |
| Team Captains, mentors | Run every board, and set boards up |
| Leads | Everything, including statuses, settings and permissions |
| Parents | Nothing, until a Lead turns on Open app |

On boards that check finished work, a student can't close their own task, even one who runs the board.
