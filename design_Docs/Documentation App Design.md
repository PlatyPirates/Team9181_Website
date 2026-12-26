# Documentation app design

Dec 26, 2026. v1 and v1.1 are built, except finding photos by what's in them; setup is in `DOCUMENTATION-SETUP.md`. The tables and functions as built are in `supabase/migrations/0084_documentation.sql` and `0086_documentation_more.sql`, which differ in names from the plan below.

Documentation becomes the team’s searchable index of everything written down. Files stay in the Team 9181 Shared drive, and the app adds the topics, tags, owners and search that folders can’t. It replaces the “Coming soon” page at /portal/documentation.

## What it does

A member types “swerve zeroing” or taps **Programming → Swerve** and gets one short list, whether the answer is a Google Doc, a PDF, a page written in the portal, or an outside link such as WPILib.

Goals for v1:

- Find any team doc in one search, by its title, its tags or the words inside it.
- One doc can sit under several topics, seasons and sub-teams without being copied.
- New files in chosen Drive folders show up by themselves.
- Every how-to has an owner, and old ones are clearly marked as old.
- People only see results they’re allowed to see.

Not goals: replacing Google Docs for writing together, moving or renaming files in Drive, or replacing Training. Training teaches a subject and tracks who finished it; Documentation is where you look something up.

## How it works with Google Drive

Drive stays the filing cabinet and the portal becomes the card catalog. A Drive file keeps its place, its link and its Google editing; the index holds a pointer and labels.

*Diagram: The index points at docs and never moves them (where docs live and how people reach them)*

Team 9181 Shared drive · Docs, Sheets, PDFs, CAD\
Portal pages · How-tos and notebook\
Web links · WPILib, Onshape, GitHub\
Documentation index · Title, topics, tags · Season, sub-team, owner · Text inside, for search · Who can see it\
Search and browse · Only what you may see\
Open the original · In Drive, portal or web\
Links in other apps · Tasks, Training, Inventory

**Folders to watch.** A Lead picks folders in the Team 9181 and Team 9181 Leadership drives. The Leadership drive was created with the Google account the portal is connected to, so the portal should already be able to reach it. Each folder has a rule: who sees its files, and which topic, type and season new ones get. Nothing in a folder appears until its rule is on.

This is a suggested start. I saw only the folder names, not what’s inside them.

| Drive folder | Starts as | Who sees it |
| --- | --- | --- |
| 00 Start Here | Pinned on Home | Everyone |
| 01 Seasons | Season taken from the subfolder name | Everyone |
| 02 CAD | Listed by file name only | Everyone |
| 03 Training & Safety | Topic: Safety | Everyone |
| 04 Business | Topic: Business | Mentors, Leads and people a Lead picks |
| 05 Outreach | Topic: Outreach | Everyone |
| 06 Photos & Video | The Media tab | Everyone |
| 07 Brand | Topic: Brand | Everyone |
| 08 Website Uploads | Off | No one |
| 99 Archive, Design | Off until a Lead looks through them | No one |
| Team 9181 Leadership (its own Shared drive) | Topic: Leadership | Lead positions and mentors a Lead picks |

**Staying up to date.** The portal’s background job asks Drive only for what changed since the last run. Renamed and moved files keep their labels. Deleted files leave search, and an organizer sees them in the Inbox.

**Opening a file.** People in the Shared drive go straight to it. Anyone else who is allowed to see it taps **Get access**, and the app shares that one file with them as a viewer. It takes that back if they stop being allowed to see it. Without a Google account, they can still read the saved text in the portal.

**Editing a Google file.** Docs, Sheets and Slides open inside the portal page in Google’s own editor, with **Open in Google** always beside it. Google does the editing and saving, so it works only for people signed in to Google who can edit that file. Everyone else gets the read-only view. Some browsers block Google’s sign-in inside another site, and phones have little room for the editor, so there the button is the main way. This needs a test on the team’s own devices before we rely on it.

## Organizing and finding

Each doc gets a few labels instead of one folder. Only a title and one topic are required, so filing takes seconds.

| Label | What it is | Example |
| --- | --- | --- |
| Topic | A two-level list that Leads and mentors edit; a doc can have several | Programming → Swerve |
| Type | What kind of doc it is | How-to, Notebook entry, Decision, Reference, Meeting notes, Form |
| Season | FRC year, or “Every season” | 2027 |
| Sub-team | The same list Attendance and Tasks use | Mechanical |
| Tags | Free words, suggested from ones already used | CAN, NEO, bumpers |
| Also called | Other words people search for | “PDH” finds “power distribution hub” |
| Owner and check-by date | Who keeps it right, and when to look at it again | Checked yearly by default |

**Search** looks at titles first, then “also called”, topics and tags, then the summary, then the text inside. It forgives small typos in titles. Results show the matching sentence, and filters narrow them by type, topic, season and sub-team.

**When search finds nothing**, the person can tap “Ask for this doc”. Requests collect in a **Wanted** list, which shows mentors what to write next.

**Old docs** stay findable but rank lower. Past its check-by date, a doc shows “Not checked since Jan 2026” and its owner is reminded. “Replaced by” sends readers to the new version.

## Screens

The app uses the Tasks and Competition look: a band of tabs on a computer, a bottom bar on a phone. The Notebook, the Wanted list and QR labels arrive in v1.1; the rest is v1.

| Screen | What’s on it |
| --- | --- |
| Home | A big search box, pinned docs, topic tiles, recently changed, and your starred docs |
| Browse | The topic tree on the left, docs on the right, with the same filters as search |
| Doc page | Title, labels, owner, summary and “Checked” mark. A portal page reads right there; a Google file opens in the page to read or edit, with an **Open in Drive** button |
| Notebook | Notebook entries for a season in date order, by sub-team, with photos |
| Add | Write a page, add a Drive file, or paste a link |
| Inbox | New Drive files that no rule could file, docs past their check-by date, and the Wanted list. For people who organize |
| Admin | Folders, topics, permissions, settings |
| Media | Photos, video, albums and logos, searchable by event, date and tag |

**Short links.** Each doc gets a short address with a QR code. Printed on the Brother tape labels Inventory already makes, it puts the mill’s how-to on the mill.

### Mockups

Names, file counts and doc titles are made up. Colored badges show what each doc is: a portal page, a Google file, a PDF, a CAD file or a web link.

**Home.** Search first, then topics, pinned docs and what changed.

![Home screen with a large search box, eight topic tiles, recent changes, pinned and starred docs](documentation-mockups/home.jpg)

**Search.** The matching words are highlighted, with filters on the left.

![Search results for swerve zeroing with season, type, kind and sub-team filters](documentation-mockups/search.jpg)

**Browse.** The same docs by topic. Old ones say when they were last checked.

![Topic tree on the left with the Swerve topic open and its docs listed](documentation-mockups/browse.jpg)

**A how-to page.** Labels, where it’s used, and the QR label are on the right. The “Used in” box and QR label come in v1.1.

![How-to page for zeroing swerve modules with steps, a drawing, labels and a QR code](documentation-mockups/doc.jpg)

**Notebook (v1.1).** Entries by date, with a PDF export for judges.

![Engineering notebook with three dated entries from different sub-teams](documentation-mockups/notebook.jpg)

**Inbox.** What a mentor or Lead sees. The Wanted box comes in v1.1.

![Inbox with new Drive files to label, docs to check and a wanted doc](documentation-mockups/inbox.jpg)

**Drive folders.** Turning a folder on first shows which files would appear and to whom.

![Admin page with a switch, audience and topic for each folder in both Shared drives](documentation-mockups/folders.jpg)

**Phone: find and read.** More holds the Notebook, plus the Inbox and Admin for the people who run the app.

![Three phone screens: Home, search results and a how-to page](documentation-mockups/phone.jpg)

**Phone: add, or ask for a doc.** The notebook entry and “Ask for this doc” come in v1.1.

![Three phone screens: add menu, paste a link, and an empty search with a button to ask](documentation-mockups/phoneadd.jpg)

## Photos, video and images

A **Media** tab makes every team photo and video searchable. The files stay in **06 Photos & Video** in Drive. Today the portal knows only the photos uploaded through a Team Events page, so older seasons can’t be searched there at all.

![Media tab with a search for robot on the field, results grouped by event, and one photo's details](documentation-mockups/media.jpg)

| You can find a photo by | Where that comes from | When |
| --- | --- | --- |
| Event, season | The Team Events page it was uploaded to, or its folder name | v1 |
| Date taken, file name, photo or video | Drive | v1 |
| Tags and title | People add them, to many photos at once | v1 |
| OK to share | The mark Team Events already uses | v1 |
| What’s in the picture, such as “robot on the field” | An image model running in a mentor’s browser | Not built. A first small trial couldn’t tell robot parts apart |

**Albums** are hand-picked sets, such as “Sponsor deck” or “Impact essay”. A photo can be in several without being copied. Logos from 07 Brand get their own view.

**Using a photo.** Pages and notebook entries get a Media picker, so nobody has to download and upload again.

**Privacy.** Nothing is marked OK to share until someone with that permission says so, and the app reminds them who has no media consent. There is no face recognition, and members aren’t found by name. The location saved inside a photo is not shown or stored. Photos from invite-only events follow the event’s own rules.

**Speed and space.** Drive’s thumbnail links [stop working after a few hours](https://developers.google.com/drive/v3/reference/files), so the app keeps its own small copy of each picture. At about 20 KB each, 10,000 photos take about 200 MB of Supabase’s free 1 GB of file storage. Full-size files load from Drive.

**Search by what’s in the picture** needs a trial first. The portal already runs a small text-reading model in the browser for receipts, so this could work the same way, with no AI fee and no photos sent to an AI company. How well it knows robot parts is untested.

## Exports and copies in Drive

Everything written in the portal also gets a copy in Drive, so the team keeps its docs even if the portal is down or replaced.

**Automatic copies (v1).** When a page or notebook entry changes, the next background run saves it as a Markdown (`.md`) file in a “Portal copies” folder, sorted by topic and season. Its pictures go beside it. The labels are written at the top of the file. Google Docs can [open `.md` files directly](https://support.google.com/docs/answer/18289341).

- **Copies go one way.** Changing the copy in Drive doesn’t change the portal page. Each copy says so at the top, with a link to the page.
- **Private pages stay private.** Copies of pages that not everyone can see go to the Team 9181 Leadership drive.
- **Deleting a page** moves its copy to a “Deleted” subfolder.
- **The index too.** Once a week, a CSV of every doc with its topics, tags and links is saved in the same place.
- **No duplicates.** Search skips the copies folder.

**Export button on every page (v1).** Copy as Markdown, download as Markdown or PDF, or save as a new Google Doc.

**Getting back in.** An `.md` file can be imported as a page, so the copies also work as a restore.

The Team Events blog isn’t built yet. When it is, its posts can use the same copies and export button.

## Where this is going: public season pages

Approved docs, photos and videos will build a public history of the team on team9181.org. A visitor opens **Seasons**, picks a year, and sees what the team did and made that year. This comes after v1, but v1 collects the labels and approvals it needs.

| On a season’s page | Filled from |
| --- | --- |
| Robot, game and a short summary | Written by the team; replaces the list typed into today’s Robots page |
| Competitions, with results and awards | The Competition app and The Blue Alliance |
| Outreach and service | Team Events |
| Offseason, such as Mock Kickoff | Team Events |
| Photos and video | Media tab, grouped by event |
| Code and CAD | Web links, such as the season’s GitHub repository |
| Docs and engineering notebook | Portal pages and Drive files |

Each competition or event can also have its own page with its photos, write-up and docs. A section with nothing approved doesn’t show.

**Two separate marks.** “OK to share” stays as it is in Team Events: the team may use the item, for example in a sponsor deck. **Show on website** is a second approval that makes it public. Photos already marked OK to share don’t go public by themselves; they become the first list to review.

**Approving.** Leads can approve, plus anyone a Lead picks. A review list lets them approve many items at once. For photos and video of people, the approver confirms that everyone shown has a media release. Approval can be taken back at any time, which removes the item from the site, though not copies people have already saved.

**What the public gets.** The site shows a copy made at approval, never the Drive file or its link. If someone edits the doc later, the public copy stays the same until the change is approved. Photo copies have their location data removed. Members’ names are left off unless the approver adds them. Items from the Leadership drive and 04 Business can’t be approved for the website.

**What v1 does now.** Every item can carry a season, an event and a page section (competition, outreach, offseason, code, notebook and so on), and approvers can mark it Show on website. Nothing is public until the season pages are built.

### Season page mockups

The starting point is [Spectrum 3847’s season pages](https://www.spectrum3847.org/seasons/), which SirFelix likes. We keep what works there and give it our own look.

| Spectrum does | Our version |
| --- | --- |
| Seasons menu listing every year beside a robot photo | Same idea in our colors, with links to the Captain’s Log, Outreach and Offseason |
| Robot, record, awards, CAD, code and photos at the top of the season | Same, with a “Treasure haul” list of awards and the game video, plus **the voyage**: the season’s events drawn as stops on a route |
| The whole build blog on the season page (51 entries for 2025), with a progress tracker beside it | **Captain’s Log**: the newest entries on the season page, filters by sub-team, a page for each entry that can be shared, and a page to read them all from Day 1 with our own tracker |
| Focus on the robot and the build | Outreach, offseason, and docs and notebook get their own sections |

Event names, dates, ranks and awards for 2024 to 2026, and the 2023 records, come from [FIRST’s event pages](https://frc-events.firstinspires.org/2024/team/9181). Records count qualification matches at official events. The triple trap line and the photos come from the team’s Robots page. The log entries, and the offseason, outreach and docs text, are samples.

**Seasons menu and list.** 2023 shows “Went to State” because its award names weren’t found.

![Seasons menu open with a featured robot and five years, above cards for 2026 to 2023](documentation-mockups/seasons.jpg)

**A season.** Siren Song, 2024.

![2024 season page with robot, results, award list, a route of events, the game video, log entries, photos, and outreach, offseason and docs sections](documentation-mockups/season.jpg)

**Reading the log from Day 1.** Every entry in order, with a ship that moves along the season’s route as you scroll. Entries can hold lists, photos, video and approved docs. Later entries load as you scroll, so a long season stays quick to open.

![The log of Siren Song with three entries and a tracker showing entry 9 of 23 between Kickoff and San Antonio](documentation-mockups/read.jpg)

**A Captain’s Log entry.** It’s written as a portal page, then approved for the website. This could be the blog planned for Team Events, so the team has one place to write.

![Log entry titled The third trap with a photo, a What we learned box, and links to CAD, code and other entries](documentation-mockups/log.jpg)

**On a phone.**

![Three phone screens: the list of seasons, the 2024 season and a log entry with a progress bar](documentation-mockups/season-phone.jpg)

## Who can see and do what

Permissions work like Tasks: role defaults a Lead can change, plus per-person overrides. Team Admins pass every check. Accounts that are only a parent have no access. A mentor or Lead who is also a parent gets in through that role.

| Permission | What it allows | Student | Sub-Team Lead | Team Captain | Mentor | Lead |
| --- | --- | --- | --- | --- | --- | --- |
| Open app | Search, read, star, ask for a doc | Yes | Yes | Yes | Yes | Yes |
| Write | Add pages and links, edit their own | Yes | Yes | Yes | Yes | Yes |
| Check | Mark a doc as checked | No | No | Yes | Yes | Yes |
| Organize | Edit any doc’s labels, topics and the Inbox | No | Own sub-teams | Yes | Yes | Yes |
| Folders and settings | Choose Drive folders and who sees them | No | No | No | No | Yes |
| Approve for website | Mark items Show on website, or take that back | No | No | No | No | Yes |
| Permissions | Edit this grid | No | No | No | No | Yes |

**Who sees a doc** is set per folder, and can be made stricter per doc: everyone, mentors and Leads, or Leads only. A Lead can also add people by name to any of these. The rule covers the title and the search snippet too, so a student never sees that a hidden file exists.

**Student pages** appear right away, marked “Not checked yet”. A mentor or captain adds the “Checked” mark. This keeps notebook entries moving during build season without a waiting line.

⚠️ The app controls what the portal shows, not Drive itself. Anyone who is a member of the Team 9181 Shared drive can still open everything in it from Google.

## Technical design

Most of the hard parts exist already, so v1 is mainly new tables, a search function and screens.

| Need | Reuse |
| --- | --- |
| Google Drive access | The team account connected in Team Events. It already has full Drive access, so there’s no new Google approval |
| Drive calls and per-person sharing | `lib/events-drive.ts`, with the general parts moved to `lib/drive.ts` |
| Page editor | Training’s editor, without quizzes, checks and tasks |
| Permission grid | The Tasks pattern (`tsk_perms`, role defaults, overrides) |
| QR codes and tape labels | Inventory’s label code |

### Tables

v1 is migration `0084`. Tables start with `doc_`.

| Table | Holds |
| --- | --- |
| `doc_entries` | One row per doc: kind (drive, page, link), title, summary, type, season, sub-team, owner, check-by date, who can see it, Drive file ID or link, short code |
| `doc_text` | The text inside, kept apart so lists stay fast |
| `doc_page_versions` | Portal page content, one row per saved version |
| `doc_topics`, `doc_entry_topics` | The topic tree, and which docs are in which topics |
| `doc_folders` | Watched Drive folders and their rules |
| `doc_sync` | Where the last Drive check stopped, and its last error |
| `doc_shares` | Access the app gave in Drive, so it removes only its own |
| `doc_stars`, `doc_wanted` | Starred docs and requests |
| `doc_perms`, `doc_role_defaults`, `doc_perm_overrides` | Permissions |
| doc\_media, doc\_albums, doc\_album\_items | Photos and videos with date, event, tags and small copy; albums and what’s in them |
| doc\_copies | Which Drive file holds each page’s copy, and when it was last saved |

### Search

Postgres [full-text search](https://supabase.com/docs/guides/database/full-text-search) handles this without a paid service: it ranks titles above body text and accepts quotes and minus signs. The `pg_trgm` extension, already used by Purchases and Inventory, covers typos. One function, `doc_search`, checks permissions before it returns a title or snippet. The tables themselves are closed to the browser.

### Keeping within free limits

- **Vercel CPU:** searching and browsing go from the browser straight to Supabase. The Drive check runs inside the existing background job with its own time limit, and skips when the daily CPU budget is nearly used up.
- **First index:** a Lead presses “Index now”, and it runs in small batches that can stop and resume.
- **Database size:** Supabase’s free plan allows [500 MB](https://supabase.com/pricing). Saved text is capped at 50 KB per file, so 2,000 files take at most about 100 MB before search indexes. A card in Admin shows the real size.
- **Drive limits:** the Drive API has [no charge at this scale](https://developers.google.com/workspace/drive/api/guides/limits). A Google Doc can be read as text only if the export is [under 10 MB](https://developers.google.com/drive/api/v3/reference/files/export); larger ones are found by title and labels.

### What gets read inside

v1 reads the text of Google Docs, Sheets and Slides. PDFs and Word files come in v1.1, and CAD, images and video are found by name and labels only.

## Build phases

v1 is useful alone: it makes the existing Drive searchable before anyone writes a new page.

1. **v1, find it.** Watched Drive folders, web links, portal pages, topics and labels, search, Browse, Inbox, permissions, sharing a file on open, editing Google files in the portal, the Media tab, exports with Drive copies, and season, event and Show on website marks.
2. **v1.1, use it everywhere.** Notebook view with PDF export for judges, a doc picker in Tasks, Training, Inventory and Team Events, QR labels, text inside PDFs and Word files, check-by reminders, the Wanted list, and finding photos by what’s in them.
3. **Later, if wanted.** Making a Google Doc from a template in the right folder, one search across every portal app, and questions answered by AI from team docs.

**After v1.1: public season pages.** The Seasons tab, a page for each year and event, and the public copies. First mockups are under “Season page mockups”.

For the notebook PDF, print a spare: the [FRC judge manual](https://www.firstinspires.org/hubfs/web/program/frc/awards/judge-manual.pdf) says judges may take team materials and typically don’t return them.

## Decisions to make

Each has a default, which the build follows unless you change it.

| Question | Default |  |
| --- | --- | --- |
| Are portal pages allowed, or should everything be written in Google Docs? | Both: short how-tos and notebook entries in the portal, long or shared writing in Google Docs |  |
| Are students members of the Shared drive? | Assume some aren’t, so the app shares files one by one | Most all of them will have access. There is a team 9181 leadership that should be searchable by lead positions and select mentors |
| Do student pages need approval before others see them? | No; they show “Not checked yet” |  |
| Who sees 04 Business? | Mentors and Leads and select others |  |
| Can parents open the app? | Yes. Parents only do not have permissions mentors and leads do though |  |
| Which topics do we start with? | Programming, Mechanical, Electrical, CAD, Safety, Business, Outreach, Brand, Competition, Team info |  |

## Risks

- **Private files showing up.** Folders are off by default, and turning one on first lists the files it would show and to whom.
- **Nobody files anything.** Folder rules label new files automatically, and unlabeled files are still searchable.
- **The Google connection drops.** The index keeps working on what it has, and Admin shows a warning with a Reconnect button.

## Update, December 26, 2026: photos and videos live in Drive

Supabase keeps only the words of a page. Photos and videos added to a page upload straight to Drive, are filed beside the page's Markdown copy, and are shown in the page through the portal, following who may see the page. Notebook entries have their own folder, `Engineering notebook / season`. YouTube links play in the page too.

On the public season pages, visitors won't need a Google account: the website serves approved photos itself. An approved Drive video needs its own copy that anyone with the link can watch, or a YouTube link.
