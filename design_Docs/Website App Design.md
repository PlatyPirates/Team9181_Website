# Website App: Design Doc

Jan 1, 2027 · @SirFelix

> Source of truth: the Claude Doc at https://claude.ai/artifact/SJLjo3d33WANC8Scdu5a2p (exported 2027-01-01). Mockup sources in project files website-editor/mockup-source/.

**Not built yet.** SirFelix likes the design and will give the go-ahead later. Until then /portal/website is a "Coming soon" page that only Leads see. The decisions at the end are still open; the defaults apply unless changed.

## Recommendation: make it its own app, called Website

The editor should be a portal app, not a page inside Settings. Leads see it, plus anyone a Lead adds.

- **It is a place to work, not a switch.** Editing needs drafts, a live preview, a publish step and history. Settings is built for one-tap choices.
- **The people are different.** A student Business Lead can be given two pages without seeing anything else about running the site.
- **Half of it exists already.** Season pages are drafted and published under Documentation > Website. Moving that tab here puts the whole public site in one app. Season docs and log entries are still written in Documentation.

The app edits words, photos, people, links and the order of sections. Colors, lettering and the layout inside each section stay in code, so no edit can break the look on a phone or in dark mode.

## What can be edited on each page

Every page can have sections reordered, hidden, copied or added. This is what is special to each one.

| Page | Edited in Website | Comes from another app | Version |
| --- | --- | --- | --- |
| Home | Top text, picture and button; mission cards; founded, seasons and awards numbers; “Come aboard” | Member and mentor counts (Crew Roster); sponsor logos | 1 |
| Crew | Intro; captains and leads; sub-teams; mentors; photos and one-line bios | Names can be picked from Crew Roster | 1 |
| Connect | Social accounts, which also feed the footer and Join Us |  | 1 |
| Our Sponsors | Intro and the “Become a sponsor” text | Sponsors, logos and levels (Grants & Sponsors) | 2 |
| Sponsor Levels | Intro, what the money funds, nonprofit text | Levels and the Admiral switch (Grants & Sponsors) | 2 |
| Join Us | Intro, the three tiles, meeting times | Where the sign-up buttons go (Recruiting) | 2 |
| Resources | Files and links |  | 2 |
| Calendar | Intro text only | Events (Team Calendar) | 2 |
| Menu and footer | Order, names, what is shown, copyright line |  | 2 |
| Seasons | Same as today, moved here | Photos and log entries (Documentation) | 2 |
| Privacy | Stays in code, because it describes what the software does |  |  |

Two things to fix whether or not this gets built:

- **Resources** is linked in the footer and still shows setup notes to visitors (“Upload your PDFs into public/docs/”). Its Download buttons go nowhere.
- **Robots & Season Log**, also in the footer, shows “Robot Name” placeholders until a season is published.

## Mockups

These are drawn with the portal’s and the website’s real styles. Dates, counts, edits and the people on the access screen are samples.

### All pages

Each page shows whether it is live, has unpublished changes, or is hidden. Anything controlled from another app is linked on the right.

![The Website app's list of pages, each marked live, changed or hidden](website-mockups/home.png)

### Editing a page

Click a section on the page or in the list, and its fields open on the right. The preview changes as you type, at computer, tablet or phone size.

![Editing the Home page: section list, live preview, and fields for the chosen section](website-mockups/editor.png)

### Editing the crew

Drag people into order, pick them from Crew Roster or type a name, and add a photo or a line about them.

![Editing captains and leads on the Crew page](website-mockups/crew.png)

### Adding a section

Nine ready-made kinds. An announcement takes a start and end date, so a kickoff or fundraiser banner takes itself down.

![Nine kinds of section to add](website-mockups/add.png)

### Publishing

Publishing shows each change beside what visitors see now, and any one can be put back. New photos ask about media releases, as season pages do today.

![Publish screen with each change beside the live version](website-mockups/review.png)

### Who can edit

Leads are always on the list. Everyone else is added by name, with the pages they can edit and whether they can publish.

![Access list with a page picker and a publish choice for each person](website-mockups/access.png)

### On a phone

Edit and Preview become two views, with the same bottom bar as the other apps.

![The page list and the Crew editor on a phone](website-mockups/phone.png)

## Who can edit and publish

Leads can do everything. Anyone else gets access one person at a time, for the pages a Lead picks.

|  | Edit drafts | Publish | Hide or add pages | Menu and footer | Give access |
| --- | --- | --- | --- | --- | --- |
| Lead | Every page | Yes | Yes | Yes | Yes |
| Added as “Edit and publish” | Their pages | Their pages | No | No | No |
| Added as “Edit, someone else publishes” | Their pages | Asks a publisher | No | No | No |
| Everyone else | App isn’t shown |  |  |  |  |

- **Asking to publish** alerts the publishers by email or phone, as each chose in Settings, and puts a number on the Website tile.
- **Two people on one page:** the second person sees who is already editing and can read but not type, until that person leaves or a Lead takes over.
- **Undoing a bad publish:** History keeps every published version of a page, with who and when. Restoring one makes it the draft, ready to publish.
- The same access list also appears in Settings > Permissions, like every other app.

## How it works underneath

Visitors keep getting fast, pre-built pages. A page is rebuilt only when someone publishes it, so editing adds almost nothing to the daily Vercel budget.

1. Today’s text is copied into the database as the first published version of each page, so nothing looks different on day one.
2. Edits save to a draft straight from the browser to Supabase, a few seconds after you stop typing. Visitors can’t read drafts; the database refuses them.
3. Publish copies the draft over the live version, keeps the old one in History, and refreshes that page.
4. If the database can’t be reached, visitors see the last published page. If there is none, they see the text built into the code.

**What is stored**

| Table | Holds |
| --- | --- |
| web_pages | One row per page: address, name, draft, live version, hidden or not, who changed it |
| web_page_versions | Every published version, with who, when and the note |
| web_page_editors | Who can edit which pages, and whether they can publish |
| web_images | Website photos, shrunk on upload, with a description for screen readers and the release answer |

**Reused:** the publish and preview approach from season pages, the photo picker and text editor from Documentation, and the public page sections as they are. Each section becomes one shared piece of code drawn by both the website and the preview, so the two always match.

**Safety:** text allows bold, italic and links only. Pasted code is dropped. Removing a page asks first, and its address can forward to another page.

## Build order

| Version | What you get |
| --- | --- |
| 1 | The app, editor and preview for Home, Crew and Connect; publish, history and the access list; text, cards, people, picture, numbers and announcement sections |
| 2 | Sponsors, Join Us, Resources, Calendar intro, menu and footer; new pages; the season pages moved in from Documentation; photo strip, files and video sections |
| Later | Publish at a set time; a nudge when someone on the Crew page leaves the team; a link to share a draft with someone who has no account |

Version 2 also connects the sponsor list to Grants & Sponsors. That app already records which sponsors show on the site and at what level, but the public page still reads a list in the code.

## Decisions for you

Each has a default that will be built unless you choose otherwise.

| Decision | Default | Other choice | Your pick |
| --- | --- | --- | --- |
| Who can students publish to? | Nobody; a Lead or chosen mentor publishes | Let chosen students publish their pages |  |
| How are students named on the Crew page? | Full names, as now | First name and last initial |  |
| Do season pages move into Website? | Yes, in version 2 | Stay in Documentation |  |
| Can people add whole new pages? | Leads only, in version 2 | Anyone who can publish |  |
| Where do website photos live? | Supabase, as small copies | Google Drive, like season photos |  |
