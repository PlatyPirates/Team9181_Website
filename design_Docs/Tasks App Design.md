# Tasks App: Design Doc

Dec 17, 2026 · @SirFelix

> Source of truth: the Claude Doc at https://claude.ai/artifact/Q6Wnz3keFifrcpCKx2zrMs (exported 2026-12-17). Mockup sources in project files tasks/mockups/.

**Built Dec 24, 2026.** v1 is written as described here, on migration `0066_tasks.sql`. Since the first draft: statuses can be edited, a Need help button was added, and Timeline moved into v1.

## Summary and goals

Tasks replaces the “Coming soon” placeholder at /portal/tasks (tag TSK) with one place to see who is doing what for the robot and the team, what is due, and what is blocked. It is built for a shop: a student checking in at a meeting should see their own next task in one tap, and a sub-team lead should see their whole board on a laptop or the shop TV.

Goals for v1:

- Every student knows their next task when they walk in, on the portal home tile and in Attendance check-in.
- Sub-team leads and mentors plan work on a board per sub-team (Mechanical, Electrical, Programming, Business, Competition) or per project (“Intake v2”, “Chairman’s essay”).
- Blocked work is visible: a task can be blocked by another task, a part on order in Purchases, or a free-text reason, and the board shows it in red.
- Due dates show on the team Calendar and in reminders, the same way Training assignments do today.
- Students can propose tasks; leads and mentors keep control of what gets assigned.

Not goals: replacing GitHub issues for code, time tracking (hours stay in Attendance / Hours), or a full Gantt planner.

## Who uses it and permissions

Permissions follow the pattern from Team Events and Training: a perm list, role defaults Leads can change in an Admin tab, and per-person overrides. Team Admins pass every check. Parents and volunteers see nothing unless a Lead turns it on.

| Perm | What it allows | Student | Sub-Team Lead | Team Captain | Mentor | Lead |
| --- | --- | --- | --- | --- | --- | --- |
| view | Open the app, see team boards and tasks | Yes | Yes | Yes | Yes | Yes |
| propose | Add a task to a board’s Ideas column (unassigned, needs a look) | Yes | Yes | Yes | Yes | Yes |
| self\_assign | Pick up an unassigned task in Ready | Yes | Yes | Yes | Yes | Yes |
| manage\_subteam | Create, edit, assign, and close tasks on boards of their own sub-teams | No | Yes | Yes | Yes | Yes |
| manage\_all | Same, on every board | No | No | Yes | Yes | Yes |
| boards | Create, archive, and set up boards and their columns | No | No | Yes | Yes | Yes |
| admin | Settings and role defaults | No | No | No | No | Yes |

Anyone can always move their own assigned tasks between In progress, Blocked, and Review, add comments and checklist ticks, and attach files. Only someone with manage rights on that board moves a task to Done when the board has “Review before done” on.

Team Captains get mentor-level task rights here, matching the Team Events decision. Sub-team scope comes from the profile `subteams` array, the same one Attendance uses.

## Core concepts

**Board.** A named set of tasks with an owner sub-team (optional), a season, and a color. Two kinds share one table: a sub-team board (one per sub-team, made automatically each season) and a project board (“Intake v2”, “Kickoff prep”, “Chairman’s award”) that can pull in people from any sub-team. Boards archive at season end and stay searchable.

**Task.** Title, description (the Training rich-text editor, minus quizzes), board, status, priority, assignees (one or more members), an optional lead assignee, start and due dates, a size estimate (S / M / L / XL, not hours), labels, a checklist, attachments, and comments. A task can have subtasks up to two levels deep; a parent shows “3/5”.

**Group.** A section of a board for one module or team (Mechanical: Intake, Drivetrain, Climber). It holds tasks and their subtasks. Its progress is finished tasks and subtasks out of all of them, not counting unaccepted ideas. Its status is worked out from its tasks, first match wins: Done (nothing open), Behind (something is late), On hold (everything left is blocked), Ready for review (everything left is waiting for a check), In progress, Not started. The people who run the board add, reorder and delete groups; deleting one keeps its tasks.

**Subtask.** A normal task with its own status, people and dates, in its parent’s group. People on a task run its subtasks: they can add, assign, change and finish them. Subtasks close without a check; the main task still gets one, and can’t close while a subtask is open.

**Expand and collapse.** “Expand all tasks” opens every group and shows every subtask; “Collapse all tasks” hides the subtasks and leaves groups open. They’re above the list on a board or project, and in the Boards list view, where they cover every board shown there.

**Adding.** “+ Add a task” and “+ Add a subtask” are thin lines, shorter than a task, so they take little room between tasks. Clicking one makes it full height, and it stays that way until it’s left empty.

**Finished tasks.** A ticked task stays where it is, greyed out, for the rest of the day. After that it’s in its group’s Completed dropdown. Finished subtasks stay under their parent. Unticking puts a task back exactly how it was: status, place, blockers and a call for help.

**Columns.** The list shows status, assignee, due, priority, size, Notes and Links on every board. People who run a board can add up to 15 more of their own: text, number, date, checkbox, a choice from a list, or links. Anyone working on a task can fill them in. Each person can drag columns into their own order and hide ones they don’t use; that’s remembered on their device.

**Project.** A board that isn’t a sub-team’s. It has its own tasks and groups, and can link groups and single tasks from any number of other boards, or none. Nothing is copied: linked work stays on its own board, is run by that board’s people, and shows on the project too. The project shows progress and a status for the whole and for each board’s share. The people who run the project can link anything they can see; the people who run a board can link its groups and tasks to any project. Deleting a project leaves linked work alone.

**Deleting.** Every delete button in Tasks has to be held down until it fills. The team admin sets how long (half a second to 10, 2 to start) under Admin → Settings. Leads can delete boards for good, one or several at once. A record of the board and its task names stays under Admin → Deleted boards until the team admin erases it; the team admin can also delete a board without leaving a record. A deleted sub-team board doesn’t come back that season.

**Who can delete tasks.** Everyone who runs the board can delete any task on it: Leads, mentors, Team Captains, its Sub-Team Leads and people picked for that board. People picked for a group run every task in that group, deleting included. A “Delete tasks” permission lets someone delete any task they can see. Everyone else can delete ideas, the tasks they made, and subtasks of tasks they’re on. The page warns them first when that includes something another person made.

**Restoring.** Deleted tasks, groups, columns, labels and files stay under Deleted on their board for 30 days. Anyone who runs the board can put them back with everything that was in them. A Lead can erase them sooner. Boards, comments, checklist steps and statuses can’t be restored.

**Status.** Every board uses the same statuses, starting with the six below. Leads can add, rename, recolor, reorder and delete them under Admin → Statuses, up to 12. Each status has a meaning (suggested, ready, being worked on, blocked, waiting for a check, finished) that drives reminders and permissions. Deleting one asks where its tasks should go, and there is always at least one Ready and one Finished status.

| Status | Meaning | Who moves it here |
| --- | --- | --- |
| Ideas | Proposed, not yet accepted | Anyone with propose |
| Ready | Accepted and can be picked up | Board managers |
| In progress | Someone is working on it | Assignee or manager |
| Blocked | Waiting on something, with a reason | Assignee or manager |
| Review | Done by the assignee, waiting for a check | Assignee |
| Done | Closed | Manager (or assignee when the board has no review step) |

**Dependencies.** A task can wait for any number of tasks, on any board, group or project, and any number can wait for it. The task panel shows both lists side by side: Waits for, and Holding up. You add to either by searching for a task or making a new one; on a board you don't run, the new one goes in as an idea for the people who run it. On a computer, hovering over a task shows a ⇢ button: click it to pick tasks, or hold and drag an arrow onto another task and say which goes first. On a phone it's in the ⋯ menu. A waiting task keeps its status, but can't be started or ticked until the others are done; tasks that had already started stay started. When the last one finishes, its people get an alert. Anyone working on either task can add or remove the link. The Timeline draws the links, in red when the dates clash; no dates move by themselves.

**Blockers.** Blocked is for work that has stopped. A Blocked task names what it waits on: another task, a Purchases request (unblocks itself when the order is marked received), or free text.

**Need help.** A button for when someone is stuck and needs a person, separate from Blocked. The task keeps its status, gets a “Needs help” tag and goes to the top of its column. The Sub-Team Leads and mentors for that board get an alert, and one of them taps “I’m on it”. The Blocked tab lists who is waiting, longest first.

**Numbers.** Tasks get a short team-wide number, shown as TSK-142, so people can say it out loud in the shop and link it from Purchases, Inventory, or a GitHub commit message.

**Templates.** A board can save task templates (“Machine a part”: checklist of drawing, CAM, cut, deburr, inspect) and a season template that creates the standard kickoff tasks in one click.

## Screens and views

Tasks is phone-first, built like Inventory: most students will use it on a phone in the shop. On desktop (md and up) it has the usual tab row; on phones that row is replaced by Inventory’s bottom bar, not the MobileTabMenu dropdown. No page scrolls sideways at 320 px.

| Tab | Route | What it shows |
| --- | --- | --- |
| My tasks | /portal/tasks | Your open tasks grouped Overdue, Today, This week, Later, plus “Up next” (top Ready task on your sub-team boards you could pick up) |
| Boards | /portal/tasks/boards | Board cards with open, blocked, and overdue counts; filter by sub-team and season |
| Board | /portal/tasks/b/\[slug\] | List: a section per group, drag tasks between groups or onto a task to make a subtask. Switch to Board (Kanban columns by status) or Timeline (start to due bars by week) |
| Task | /portal/tasks/t/\[number\] | Full task: description, checklist, sub-tasks, blockers, attachments, comments, activity history |
| Blocked | /portal/tasks/blocked | Every blocked task across boards with its reason and age, for the weekly leads meeting |
| Admin | /portal/tasks/admin | Role defaults, overrides, settings, season templates (Leads only) |

**Task panel.** Clicking a card opens the task in a side panel on desktop and a full page on phones, so a board does not lose its place. Every field saves inline with the “✓ Saved” mark.

**Quick add.** A one-line box at the top of each column and on My tasks. Typing `@name`, `#label`, and `!fri` sets assignee, label, and due date.

**Shop TV view.** /tv on a paired screen, or /portal/tasks/b/\[slug\]?tv=1 for someone signed in, shows a read-only, auto-refreshing board in large type for the shop screen, using the same paired-device approach as the Attendance kiosk so it needs no sign-in. Boards slide across. Drag or swipe, the arrow buttons, the dots or a remote's arrow keys change the board, and there is a pause button and a countdown to the next one.

**Phones.** The board shows one column at a time with status chips across the top; a long press on a card moves it.

### Phone layout

The phone layout copies Inventory’s shell (`app/portal/inventory/_components/shell.tsx`) so the two apps feel the same in the hand.

- **Bottom bar** below md, with icon + label slots: Mine (⌂), Boards (▦), Add (+), Blocked (⛓), Search (⌕). Leads and mentors get a sixth Admin (⚙) slot that opens a small menu, like Inventory. Red count badges on Mine and Blocked.
- **Board on a phone** shows one status at a time. A row of status chips with counts sits at the top; swiping left or right moves between statuses. Cards stack full width.
- **Moving a task** uses big buttons as well as long press. Each card has a ⋯ button and the task page has a row of large buttons for the next likely step (Start, Blocked…, Send for review, Done). Blocked… opens a bottom sheet to pick the blocker.
- **Text size.** The Aa button sets how big tasks are written on that phone: extra extra small, extra small, small (the default), medium or large. In the small sizes a task's name stays on one line, cut off with “…” if it's long, with status, due date and assignees on a smaller line below.
- **Stats.** The Stats button next to Aa turns status, due date, assignees, progress and the rest on or off for every task on that phone. With all of them off, a task is one line.
- **Apps button.** Just the icon, above the bottom bar on the left. It and the + button tuck into the edges while scrolling down.
- **Bottom sheets** for every quick action: move status, assign, set due date, filter and sort, add a blocker, new task. Same `Sheet` component Inventory uses, with a full-width confirm button.
- **Floating + button** above the bottom bar on My tasks and boards, which tucks into the right edge while scrolling down, like Inventory’s Parts list.
- **Task page** is a full page on phones (not a side panel): title, status button row, checklist with 44 px tap targets, then details, blockers, and comments. The comment box sticks above the bottom bar.
- **Fast and offline-tolerant**: data loads in the browser through `tsk_` RPCs and the last lists are cached in local storage, so My tasks shows at once in a shop with weak Wi-Fi. Checklist ticks and status moves update the screen right away and retry in the background.
- **Scan to open**: printed task cards or bin labels can carry a QR of the task link; the Inventory scanner recognises TSK-n codes too.

### Previews

Mockups with sample data, in the portal’s colors and fonts. Names and tasks are made up.

**My tasks.** Open tasks grouped by when they are due, with Up next, season counts, and the week’s meetings beside them.

![My tasks](tasks-mockups/mine.png)

**Board.** A sub-team board in Kanban view. Blocked cards have a red edge and say what they wait on.

![Mechanical board](tasks-mockups/board.png)

**Task panel.** Clicking a card opens it beside the board.

![Task panel](tasks-mockups/task.png)

**Blocked.** Every blocked task across boards, oldest first.

![Blocked tab](tasks-mockups/blocked.png)

**Phones.** A board one column at a time, My tasks, and the Attendance check-in screen with today’s tasks.

![Phone views](tasks-mockups/phone.png)

**Phones: My tasks, a board, a task.** Inventory-style bottom bar with badges and an Admin slot, the floating + button, status chips with Filter and Sort on a board, and a task page with big next-step buttons and large checklist boxes.

![Phone views: My tasks, board, task](tasks-mockups/phone-nav.png)

**Phones: sheets and check-in.** Marking a task blocked and adding a task both use bottom sheets with big tap targets. After checking in at the kiosk or with the QR, Attendance shows today’s tasks.

![Phone views: blocked sheet, new task sheet, check-in](tasks-mockups/phone-sheets.png)

## Links to other portal apps

Tasks reads from the other apps and links back to them; it never writes into another app’s tables except where noted.

| App | Link | Phase |
| --- | --- | --- |
| Portal home | Tasks tile shows your next task and a red badge with your overdue plus Review-waiting count (tileBadges) | v1 |
| Calendar | Tasks with due dates appear as all-day items on the portal calendar and in personal .ics feeds, like Training due dates (/api/tasks/due) | v1 |
| Attendance / Hours | After check-in, the confirmation screen and “Here” page show “Your tasks today” with a link | v1 |
| Purchases | A task can be blocked by a purchase request; the request page lists the tasks waiting on it; marking it received unblocks them | v1 |
| Profile | Profile shows open task count and a link to My tasks | v1 |
| Inventory | A task can link parts by IPN (“needs 4x FST-M3X10”); the part page lists open tasks using it. It lists parts only; stock isn't reserved | Built |
| Training | A task can require a module or badge (“Lathe sign-off”) before someone can be assigned; the picker warns instead of blocking | Built (sign-off badges and modules) |
| Team Events | An event can hold a task checklist (“bring banner”, “print flyers”) that shows on its sign-up page. Organizers can add to it and run those tasks | Built |
| GitHub | Commit messages with TSK-142 add a link to the task (webhook) | Built, needs `GITHUB_WEBHOOK_SECRET` |

## Notifications and reminders

Alerts go through the existing channels (portal email via Resend, ntfy push) and each one has an on/off switch in Profile → Notifications, stored in `notification_prefs`.

| Alert | Goes to | Default |
| --- | --- | --- |
| You were assigned a task | Assignee | On |
| Someone commented or @mentioned you | Assignees and mentioned people | On |
| Your blocker finished or your part arrived | Assignee of the waiting task | On |
| Task due tomorrow | Assignee | On |
| Task overdue (daily digest) | Assignee, plus board managers for tasks 3+ days late | On |
| A task is waiting for review | Board managers | On |
| A new idea was proposed on your board | Board managers | Off |

Due and overdue alerts run in the existing background schedule (the Lead-controlled pg\_cron tick), once a day in the afternoon Central time, the same slot Training due alerts use. No new cron job and no per-page polling, to stay inside the Vercel CPU budget. Boards refresh live through the Supabase realtime channel only while a board page is open.

## Data model and migration

As first planned (the built version is in the migration file): one migration, `0066_tasks.sql` (after 0050\_team\_events), with the `tsk_` prefix. RLS on every table; checks go through `tsk_can(perm)` and `tsk_can_board(board_id, perm)` SQL helpers like `evt_` and `trn_` use.

| Table | Key columns |
| --- | --- |
| tsk\_perms, tsk\_role\_defaults, tsk\_perm\_overrides | Same shape as evt\_\*; seeded with the defaults above |
| tsk\_settings | Single row: review\_default, overdue\_escalate\_days (3), due\_alert\_hour, tv\_enabled |
| tsk\_boards | id, slug, name, kind (subteam / project), subteam, season, color, column\_names jsonb, review\_required, archived\_at |
| tsk\_board\_members | board\_id, member\_id, role (manager / member); project boards only, sub-team boards use profile subteams |
| tsk\_tasks | id, number (sequence, shown TSK-n), board\_id, parent\_id, title, body jsonb, status, priority, size, start\_on, due\_on, position, created\_by, closed\_at, closed\_by |
| tsk\_assignees | task\_id, member\_id, is\_lead |
| tsk\_labels, tsk\_task\_labels | Per-board labels with color |
| tsk\_checklist | task\_id, position, text, done, done\_by, done\_at |
| tsk\_blockers | task\_id, kind (task / purchase / text), blocker\_task\_id, purchase\_id, note, resolved\_at |
| tsk\_comments | task\_id, author\_id, body, created\_at, edited\_at |
| tsk\_attachments | task\_id, path in a private `tasks` bucket (moves to the NAS with the rest of uploads), name, size |
| tsk\_activity | task\_id, actor\_id, verb, from, to, at; written by triggers, drives the history list |
| tsk\_templates | board\_id or null for team-wide, kind (task / season), payload jsonb |

RPCs: `tsk_move(task, status, position)` (checks perms, writes activity, clears blockers on Done), `tsk_my_counts()` for the tile badge, `tsk_due_between(from, to)` for Calendar. The `soon` flag comes off the Tasks entry in lib/portal-apps.ts and the page guard swaps from requireLead to a Tasks permission check.

## Build phases

| Phase | Contents |
| --- | --- |
| v1 | Boards (sub-team and project), tasks with all six statuses, assignees, due dates, priority, size, labels, checklist, comments, attachments, blockers (task, purchase, text), My tasks, Board (Kanban, List and Timeline), editable statuses, Need help, Task panel, Blocked tab, quick add, permissions + Admin, alerts, home tile badge, Calendar due dates, Attendance check-in “Your tasks today”, Profile count |
| v1, second part (`0067_tasks_groups.sql`) | Groups with progress and status, subtasks two levels deep, Completed dropdown, changing status, assignee, due, priority and size in place |
| v1, third part (`0068_tasks_columns.sql`) | Notes, Links and added columns, drag to reorder columns, progress and status on tasks with subtasks, unticking restores the old status |
| v1, fourth part (`0069_tasks_delete_boards.sql`) | Deleting boards for good, Deleted boards page, hold-to-delete buttons |
| v1, fifth part (`0070_tasks_delete_rules.sql`) | Who can delete tasks, people who run one group, Delete tasks permission |
| v1, sixth part (`0071_tasks_restore.sql`) | Restoring deleted things, warning before deleting other people’s work |
| v1, seventh part (`0072_tasks_projects.sql`) | Projects that link groups and tasks from other boards |
| v1.1, built (`0073_tasks_more.sql`) | Boards list view, templates (task and season), Shop TV view, Grants & Sponsors steps in My tasks, Inventory part links, Training prerequisites, Team Events checklists |
| Later, built (`0073_tasks_more.sql`) | GitHub commit links, recurring tasks, per-board burndown chart, CSV export, end-of-season report of who finished what |
| Later, built (`0074_tasks_dependencies.sql`) | Dependencies between tasks, drag arrows, Timeline links; Shop TV swipe, pause and countdown |

## Decisions

v1 was built on the defaults below. Also: students can’t approve their own finished tasks on boards that check work, even if they run the board.

1. Can students self-assign from Ready, or must a lead assign? Default: students can self-assign.
2. Should “Review before done” be on by default for new boards? Default: on for sub-team boards, off for project boards.
3. Do parents get view access, for example to see their student’s tasks? Default: off; a Lead can turn it on.
4. Should tasks be private to a board’s members on project boards (for surprise or sponsor work)? Default: everyone with view sees every board; a board can be marked Leads-and-mentors only.
5. Is size (S / M / L / XL) useful, or would you rather leave estimates out? Default: keep it, optional.
6. Should finishing a task count toward anything in Attendance / Hours or badges? Default: no, tasks stay separate from hours.
7. Should the season template (kickoff tasks) be in v1 instead of v1.1? Default: v1.1.
8. Is the Shop TV view worth building, and does the shop have a screen for it? Default: v1.1.
