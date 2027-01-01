# Checklists app design doc

Jan 1, 2027 · @SirFelix

**Recommendation: make Checklists its own portal app, and show each list on the event it belongs to.** You write a template once, such as Comp pack-up, then start a fresh list from it for every event. Version 1 was built on Jan 1, 2027 (migration 0124, `CHECKLISTS-SETUP.md`).

## Where it should live

Its own app, with a Checklists box on Team Events pages and a link from Calendar events.

| Option | What works | What doesn’t |
| --- | --- | --- |
| **Own app (recommended)** | Holds lists with or without an event; can work with no signal; simple enough for someone who only ticks boxes | One more tile on the portal home |
| Tab in Tasks | People and boards are already there | 42 things to pack would bury real build work; its phone bar is already full |
| Tab in Team Events | Pack-up lists sit beside the event | Nowhere to put Shop close-down or a list for an ordinary meeting |

The portal already has four things called a checklist. They stay, with one renamed.

| Today | What happens to it |
| --- | --- |
| “Checklist” box on a team event (it holds real tasks) | Gone. Things to bring go on a checklist. Tasks linked to the event still show, under **Tasks** |
| Steps inside a task | Stays. It is for finishing one job |
| Pit Crew’s before-match checklist | Stays. It already starts fresh each match and works offline |
| Checklist widget on dashboards | Stays. A widget showing a real list comes in version 2 |

## Mockups

These use the portal’s colors, lettering and layout. People, items, counts and bins are samples. The two events and their dates are real. Scanning, Purchases requests and carrying missing items over come in version 2.

### All lists

Open lists come first, soonest due at the top. Stuck items and your own items sit on the right.

![The Checklists home page: four open lists with progress bars, stuck items and your own items](checklists-mockups/1-home.png)

### One list

Sections fold away when you don’t need them. A tiny “Checked off by” tag shows who ticked each item. Clicking an item opens its details on the right.

![The Space City pack-up list, 24 of 42 packed, with a stuck torque wrench open on the right](checklists-mockups/2-list.png)

### On a phone

Tap anywhere on a row to tick it. Ticked items drop to the bottom, and Undo stays up for a few seconds. The ⋯ button opens notes, photos and **It’s stuck**.

![Three phone screens: my items, ticking a list, and marking an item stuck](checklists-mockups/3-phone1.png)

### Counts, bringing it home, and finishing

An item with a count opens a + and − instead of a plain tick. Ticks made with no signal are kept on the phone and sent later. Finishing asks what to do about anything that didn’t come back.

![Three phone screens: counting batteries with a photo, bringing things home with no signal, and finishing a list](checklists-mockups/4-phone2.png)

### Starting a list

Pick a template and an event. Due times and who does what are filled in from the template, and you can change any of them before starting.

![Starting the Houston pack-up from the Comp pack-up template](checklists-mockups/5-start.png)

### Writing a template

Type items, paste a list from a spreadsheet, or scan a part from Inventory to bring its bin along.

![Editing the Comp pack-up template: items, counts, bins, rounds and who can tick](checklists-mockups/6-template.png)

### On the event page

Organizers see how packing is going without leaving the event. Everyone else sees their own part.

![The Space City event page with a Checklists box above the To do box](checklists-mockups/7-event.png)

### Buildspace projector

Added Jan 1. What’s left, what’s stuck and what was just checked off, updating live.

![The projector screen: items by section, stuck items and the latest ticks](checklists-mockups/8-projector.png)

## How it works

- **Templates and lists.** A list is a copy. Changing the template later never changes a list already in use. Anyone who can change the template can also save a list back over it.
- **Rounds.** A template can have up to three rounds, such as Pack, Load trailer and Bring home. Each item gets one tick per round, so the same list shows what left the shop and what came back.
- **Must-have and optional.** A list can’t be finished with must-have items open unless whoever runs it chooses “Finish anyway” and says why.
- **Who does it.** Give a whole list, a section or one item to people or a sub-team. Anything left open says “Anyone”, and a member can take it.
- **Who can check it off.** Anyone who can see the list, by default. A list, a template or one item can be limited to the people on it. Whoever runs the list can always tick.
- **Stuck.** Four reasons: can’t find it, it’s broken, we need more, I need help. The item turns orange and the people running the list get an alert. One tap turns it into a task.
- **Notes and photos.** Any item can have both. A template can require a photo before the item counts as done.
- **Reminders.** People with open items hear about it the day before and two hours before it’s due, through the alerts they chose in Settings.
- **Repeating lists.** Shop close-down can start itself for each shop meeting on the Calendar.
- **Two phones at once.** Both see ticks within seconds. If two people tick the same item offline, the first tick counts and both are kept in the history.

## Starter templates

You would get these to edit, instead of starting from an empty page.

| Template | For | Rounds |
| --- | --- | --- |
| Comp pack-up | Competitions | Pack, Load trailer, Bring home |
| Robot inspection prep | Competitions | One |
| Pit set-up and tear-down | Competitions | Set up, Tear down |
| Outreach kit | Outreach and service events | Pack, Bring home |
| Shop close-down | Shop meetings | One |

## Who can do what

These are the starting permissions. Leads can change them under Admin, and they also show in Settings > Permissions.

|  | See lists | Tick and mark stuck | Start and run lists | Change templates | Settings |
| --- | --- | --- | --- | --- | --- |
| Lead | All | All | Yes | Yes | Yes |
| Mentor, Team Captain | All | All | Yes | Yes | No |
| Sub-Team Lead | All | All | For their sub-team | Only ones shared with them | No |
| Student | All | All, unless a list or item is limited to the people on it | No | No | No |
| Parent | Events they’re helping at | Items given to them | No | No | No |

- An event’s organizers can always start and run lists for that event.
- A list can be narrowed to only the people on it. Mentor-only lists are hidden from students.
- Unticking someone else’s item is allowed, and the history shows who did it.

## What it connects to

| App | Link | Version |
| --- | --- | --- |
| Team Events | Checklists box on the event, and who is going | 1 |
| Team Calendar | Link on the event, and repeating lists for meetings | 1 |
| Tasks | Turn a stuck item into a task | 1 |
| Inventory | Show the bin for a linked part; scan to add or tick | Bin in 1, scanning in 2 |
| Purchases | Start a request for something used up or lost | 2 |
| Dashboards | Packing progress as a widget | 2 |

## Build order

Aim to have version 1 in use by mid-February, so a practice pack-up can happen before Space City on March 6.

| Version | What you get |
| --- | --- |
| 1 | The app, templates, rounds, sections, counts, assigning, stuck, notes and photos, offline ticking, reminders, permissions, the event box, the buildspace projector, and a printed copy |
| 2 | Scanning to tick, Purchases requests, dashboard widget, carrying missing items to the next list |
| Later | Pit Crew’s before-match list run from the same templates; a list of what gets lost or stuck most often |

It needs one database change, run before the code goes live. Ticks save straight from the phone to the database, so it should add very little to the Vercel budget. Offline ticking reuses what Pit Crew already does.

## Decisions for you

Version 1 uses the defaults, except where “Your pick” says otherwise.

| Decision | Default | Other choice | Your pick |
| --- | --- | --- | --- |
| Where does it live? | Its own app, shown on event pages | A tab in Team Events |  |
| What is it called? | Checklists | Something more pirate, such as Ship’s Manifest |  |
| Rounds for pack-up | Pack, Load trailer, Bring home | Pack and Bring home only |  |
| Who can tick an item given to someone else? | Anyone who can see that list | Only that person and whoever runs the list | Anyone, with a switch to limit it (Jan 1) |
| Does unfinished packing alert Leads? | Yes, at the due time, if must-haves are open | Only the people running the list |  |
| Can parents help? | Only with items given to them | No parents |  |
