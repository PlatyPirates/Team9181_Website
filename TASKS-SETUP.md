# Tasks setup

Tasks replaces the "Coming soon" placeholder at `/portal/tasks`. Design doc: `design_Docs/Tasks App Design.md`.

## 1. Database

Run `supabase/migrations/0066_tasks.sql` in the Supabase SQL editor (after 0065). It is safe to run twice.
Then run `supabase/migrations/0067_tasks_groups.sql` (groups and subtasks), also safe to run twice. Then run `supabase/migrations/0068_tasks_columns.sql` (Notes, Links and added columns, and unticking), also safe to run twice. Then run `supabase/migrations/0069_tasks_delete_boards.sql` (deleting boards for good, and how long delete buttons are held), also safe to run twice. Then run `supabase/migrations/0070_tasks_delete_rules.sql` (who can delete tasks, and people who run one group), also safe to run twice. If you ever run 0066 again, run 0067 to 0070 again after it.
**Run both before the new code goes live**: until then the Tasks pages only show an error.

It adds the `tsk_*` tables and functions, three columns on `notification_prefs` (`tsk_email`, `tsk_push`, `tsk_muted`),
a private `tasks` storage bucket (25 MB a file), and a trigger on `pur_requests` that unblocks tasks when their order arrives.

The five sub-team boards for the season are made the first time someone opens Tasks.

## 2. Optional

- `TASKS_FROM_EMAIL`: sender for Tasks emails. Falls back to `TRAINING_FROM_EMAIL`, then `RECRUITING_FROM_EMAIL`.
- Nothing new to schedule. Due and late reminders run once a day with the existing background schedule, after the hour set
  in Tasks → Admin → Settings (default 4 PM).

## 3. When alerts go out

| Alert | Who | When |
|---|---|---|
| Given a task, a comment or @mention, unblocked, ready to check or sent back | The people on the task, or who run the board | Right away |
| Need help | The board's Sub-Team Leads and mentors, and anyone added under the board's ⚙ | Right away |
| Due tomorrow | People on the task | The afternoon before |
| Late | People on the task | 1 and 3 days late, then weekly |
| Late, to the people who run the board | See above | 3 days late (setting), then weekly |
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
