# Checklists setup

Checklists (`/portal/checklists`) holds the lists the team runs again and again: pack-up, pit set-up, inspection prep, shop close-down.
Design doc: `design_Docs/Checklists App Design.md`.

## 1. Database

Run `supabase/migrations/0124_checklists.sql` in the Supabase SQL editor (after 0123), **before** the code goes live.
It is safe to run twice. It adds the `chk_*` tables and functions, a private place for item photos, the Checklists rows
in Settings, and five starter templates: Comp pack-up, Outreach kit, Pit set-up and tear-down, Robot inspection prep
and Shop close-down. Change their items to match what you really own.

Then run `supabase/migrations/0125_checklist_events.sql`. It lets one list be linked to several events.
Then run `supabase/migrations/0126_checklist_calendar_twins.sql`. It shows a list linked to a Calendar event on that event's Team Events page too.
If you ever run 0124 again, run 0125 and 0126 again after it.

There are no new environment variables.

## 2. Who can check things off

- By default anyone who can see a list can check off anything on it. A tiny "Checked off by" tag shows who did.
- **One item:** open the item, Edit this item, put someone on it, then Who can check it off.
- **A whole list or template:** tick "Only people on an item can check it off" under People.
- **Every new list:** Checklists > Admin > Settings.

An item with nobody on it stays open to everyone, and whoever runs the list can always check things off.

## Linking a list to events

Start a list and Edit list both have **Events it's for**. Pick any number of Team Events and Calendar dates.
A name that sounds like an upcoming event gets a "Is this for …?" suggestion. The list shows on every linked event.
When you start from a template, due times count from the first event's start and the last one's end.

## 3. Buildspace projector

1. On your own device: **Checklists > Admin > Buildspace screen > + Add a screen**. You get a pairing code.
2. On the projector's computer, open `/checklist-tv` and type the code. It stays paired, with no sign-in.

Ticks show up as they're made, and the corner says **Live**. It also checks again by itself, so it catches up after
losing the internet. The screen can only look, never change anything. Remove it on the same Admin page.

## 4. Without a signal

Open the list while you still have a connection and keep the page open. Ticks are saved on the phone, marked
"waiting to send", and go out when the signal is back. The page can't be opened from scratch with no connection,
so for a place with no signal at all, use **⋯ > Print**.

## 5. Reminders and lists that start themselves

These run with the portal's background jobs, on the schedule a Lead already picks, so they can be up to one run late.
"Something's wrong" alerts go out right away to whoever runs the list.

## 6. Names that changed

Team Events had its own "Checklist" box, which made real tasks. Things to pack, bring or get ready now go on a checklist.
Tasks already on an event still show there under "Tasks". To put another one there, open the task and link it to the event.
