# Documentation setup

Documentation replaces the "Coming soon" placeholder at `/portal/documentation`. Design doc: `design_Docs/Documentation App Design.md`.

## 1. Database

Run `supabase/migrations/0084_documentation.sql` in the Supabase SQL editor, after 0083. It is safe to run twice.
**Run it before the new code goes live**: until then the Documentation pages only show an error.

If you ever run 0044, 0066 or 0075 again, run 0084 again after it. They share the function that decides who may open uploaded files.

**v1.1:** run `supabase/migrations/0086_documentation_more.sql` after 0085. It is safe to run twice.
If 0084 is ever run again, run 0086 again after it.

**Faster inbox count:** run `supabase/migrations/0099_doc_inbox_speed.sql` after 0098. The portal home, My Dashboard and Documentation all wait for that count. If 0084 is ever run again, run 0099 again after it.
Run it before the v1.1 code goes live: until then the Notebook, the Wanted list, docs attached in other apps and saving in Documentation can fail.

It adds the `doc_*` tables and functions, a private `documentation` storage bucket for page pictures and photo previews,
and a trigger that puts photos uploaded in Team Events into the Media tab once their folder is on.

There are no new environment variables. It uses the Google account connected in Team Events → Admin → Settings.

## 2. Turn on Drive folders (Admin → Folders)

1. **+ Add folders**, open Team 9181, **Use "Team 9181"**, then **List each folder**. Everything starts off.
2. Do the same for Team 9181 Leadership, and pick **The whole drive as one**. It starts as Leads only.
3. **Look now** reads the folders. Stay on the page while it runs; the first time can take several minutes for a big drive. Leaving is fine too, and the background job carries on slowly.
4. Turn a folder on. You see how many files it has, and which ones, before anyone else does.
5. Set **Who sees it** and **New files go to** for each one. A starting point:

| Folder | Who sees it | New files go to |
|---|---|---|
| 00 Start Here | Everyone | Team info, pinned on Home |
| 01 Seasons | Everyone | Season from the folder name |
| 02 CAD, 03 Training & Safety, 05 Outreach | Everyone | CAD, Safety, Outreach |
| 04 Business | Mentors and Leads, plus the people you pick | Business |
| 06 Photos & Video | Everyone | Media tab, season from the folder name |
| 07 Brand | Everyone | Brand, or Logos |
| 08 Website Uploads, 99 Archive, Design | Leave off for now | |
| Team 9181 Leadership | Leads only, plus the mentors you pick | A topic of your choice |

This controls what the portal shows. Anyone who is a member of a Shared drive can still open everything in it from Google.

## 3. Pages in Drive (Admin → Settings)

Only the words of a page are kept in Supabase. Photos and videos added to a page go straight from the browser to Google Drive, and the page shows them from there. Pick where they go, along with a Markdown copy of every page.

- **Pages everyone can see:** a folder in Team 9181.
- **Pages only some people can see:** a folder in Team 9181 Leadership.

The app makes a "Portal copies" folder in each. Notebook entries go in `Engineering notebook / 2027` and other pages in `topic / season`. Each page has its own folder there, with its Markdown file, photos and videos. New uploads wait in "Photos and videos" until the next background check files them.

Until you pick, photos and videos go to the connected Google account's My Drive, in "Portal page photos and videos". They move by themselves once you pick, and also when a page becomes private.

Don't delete photos or videos from these folders: they are the originals, and the page shows them from there. The Markdown files are only copies.

 Copies go one way, and a list of every doc is saved there once a week.

## 4. Who can do what (defaults, change in Admin → Permissions)

| Role | Default |
|---|---|
| Students | Search, read, star, write pages, add links and photos, edit their own |
| Sub-Team Leads | Also edit docs in their own sub-teams |
| Team Captains, mentors | Also check docs, and edit any doc's labels, topics and the Inbox |
| Leads | Everything, including folders, settings, website approval and permissions |
| Parents | Nothing, until a Lead turns on Open Documentation |

"OK to share" on photos uses the Team Events permission. "Show on website" is separate, and nothing is public until the season is published too (see 5g).

## 5. What v1.1 added

- **Notebook:** entries by the day of the work. **Export PDF** opens a print page with a cover, a list of entries and page numbers. Names show as first name and last initial, or not at all.
- **Words inside PDFs, Word, Excel, PowerPoint and text files** up to 25 MB. Files already in the index are read by the background job, a few at a time, so it can take a day or two after 0086. A scanned PDF is a picture, so it has no words to find.
- **Ask for this doc:** shows when a search finds nothing. Asks go to Inbox → Wanted, for the people who have the Inbox.
- **Check-by reminders:** a doc's owner is told once it's past its check-by date, then every 30 days until it's checked. The same alert tells people when a doc they asked for is ready. Everyone can turn these off in Settings → My Notifications.
- **QR labels:** on each doc, **Print label** makes a paper card or a Brother tape label. The code opens `www.team9181.org/d/…`, so labels only work once this is live on the main site.
- **Docs in other apps:** **+ doc** on a task, training module, part or team event. The doc then lists them under **Used in**.

## 5a. What 0087 added

Run `supabase/migrations/0087_documentation_drive_files.sql` after 0086, before the code goes live. Rerun it if 0084 or 0086 is ever run again.

- Pictures already in Supabase move to Drive in the background, or with **Look now**. Each one is deleted from Supabase only after Drive has an identical copy. The small previews Media kept there are deleted too, because they now come from Drive.
- Videos can go in a page: from a device, from Media, or by pasting a YouTube link. Drive videos play in Google's player, so the viewer has to be signed in to a Google account that can open them. **Get access** under the video fixes that for members. YouTube videos have to be Public or Unlisted.

## 5b. What 0088 added

Run `supabase/migrations/0088_documentation_page_folders.sql` after 0087.

- Each page gets its own folder in Drive. Pages saved earlier move into theirs in the background.
- **Folder in Drive**, beside the labels when writing a page: pick where that page's folder goes, or leave it automatic. It needs the **Pick Drive folders** permission, which Sub-Team Leads, Team Captains, mentors and Leads have by default. Change it in Admin, Permissions.
- Leads can pick any folder in the team Drive. Others can pick from the folders Documentation shows them.
- A page limited to some members only uses a picked folder in the same drive as the private copies. Otherwise it stays with the private copies.

## 5c. Sizes and places for photos and videos

No migration needed. When writing a page, press **Size and place** under a photo or video:

- Small, Medium, Large or Full, or drag the round corner handle on a computer.
- Left or Right puts words beside it. Two or three small ones on the same side sit in a row.
- The arrows move it up or down the page. Dragging it works too.
- Phones put the words below instead of beside. Markdown files keep sizes and places as HTML, which most programs that show Markdown can draw. Copies made before this change pick it up the next time the page is saved.

## 5d. Layouts, and the same for Training

No migration needed.

- **Layout** in a page's toolbar: pick a ready-made structure (columns, rows or a grid), then add photos, videos or words to each section. A section can be split again. Its buttons show under the toolbar when the cursor is in it.
- Training lessons have a **Layout** block with the same structures, and a **Size** and **Place** for images and videos. Quizzes, checks and tasks can't go inside a layout.
- Phones show the sections one under the other. Markdown files keep them as HTML tables, and importing the file brings the sections back. Pictures have to be added again.

## 5e. Training and Grants & Sponsors files in Drive

Run `supabase/migrations/0089_app_files_in_drive.sql` after 0088. If 0084 or 0086 is ever run again, run 0087, 0088 and 0089 again after it.

It uses the two folders picked in Documentation, Admin, Settings:

- **Training pictures and files** go in the whole team's folder: Training / the lesson's name.
- **Hands-on task photos** go in the private folder: Training / Hands-on task photos.
- **Sponsor files, logos and write-ups** go in the private folder: Grants & Sponsors / season / funder and title. Anyone who can open that Drive folder can open them there, so check who has access to it.
- **Records marked confidential** go in "Portal files" in the team Google account's own My Drive, which isn't shared with anyone. They move at the next background check after someone changes the switch.
- A sponsor write-up is a Markdown copy of the answers, what was sent, and the handoff notes. It leaves out amounts, contacts and private notes. It needs the private folder to be picked.
- Files already in Supabase move over in the background, or with **Look now**. Each is removed from Supabase only once Drive has an identical copy. Files added in the last two hours wait.
- If Google Drive can't be reached, an upload goes to Supabase and is moved later.

Published lessons and the files in them show up in Documentation's search, marked Training. Quiz questions are left out. Sponsor files stay out of that search.

## 5f. Purchases and Finances files in Drive

Run `supabase/migrations/0090_purchase_files_in_drive.sql` after 0089. If 0089 is ever run again, run 0090 again after it.

Files go in the private folder, at full size, any kind, up to 5 GB:

- **Purchases / season / P-0012 and title**: receipts, quotes, invoices and other files on a purchase.
- **Purchases / season / Orders**: files on an order, named with the date, vendor and order number.
- **Purchases / Tax certificates**: vendors' certificates.
- **Finances / season / Receipts**: named with the date and store.

Files already in Supabase move over the same way as above. Removing a file in the portal puts it in Drive's trash. These files stay out of Documentation's search.

Not built: finding photos by what's in them. A small trial on the three robot photos on the public site told a robot from a logo, but couldn't reliably pick out parts. The model is also about 600 MB, too big to run on the website's server.

## 5g. Public season pages

Run `supabase/migrations/0091_season_pages.sql` after 0090, before the new code goes live. If 0084 or 0086 is ever run again, run 0091 again after it.

It adds drafts for 2023 to 2026. Nothing is public until someone with the Website permission (Leads to start) publishes a season in **Documentation → Website**, a tab only people with that permission see.

1. Open a season, fill in what you have, and press **Preview**. Empty parts don't show, and each section has its own switch.
2. **New log entry** writes a Captain's Log page. It's a page in Documentation, with a day and a season.
3. Approve log entries, docs and photos with **Show on website**. In Media, use Select to approve several photos at once. Each one needs a season label.
4. Press **Publish**. **Unpublish** takes the whole season off again.

- Visitors see what was approved, as it was then. Later edits wait for **Approve the changes**, and edits to the season page wait for **Publish changes**.
- Visitors need no Google account. The website shows photos and files itself, from copies in a "Website copies" folder in Drive.
- A video from Drive gets a copy that anyone with its link can watch, while a published page shows it. Google has to allow sharing outside the team for that. If it doesn't, the Website page says so, and a YouTube link in a page works instead.
- Google Docs, Sheets and Slides show as PDFs.
- Pages with photos that were approved before 0091 need approving again, because nobody was asked about media releases for them.
- A photo that's taken back can stay visible for up to about an hour to someone who has its address.
- Until the first season is published, the menu keeps showing Robots. After that, Seasons takes its place and `/robots` leads there.

## 6. Check these with the real accounts

Testing used a stand-in for Google Drive and for Supabase, so try these once:

- Look now on the real drives, including Team 9181 Leadership.
- Opening and editing a Google Doc inside a page, on a school computer, an iPad and a phone. If Google won't sign in there, **Open in Google** is beside it.
- **Get access** as a student who isn't a member of the Shared drive.
- Uploading a photo in Media, and a picture in a page.
- A page's copy showing up in Drive.
- A picture added to a lesson, and a file added to a sponsor record.
- A word that's only inside a PDF, a day after 0086.
- The notebook's PDF from Chrome, and a printed QR label scanned with a phone.
- A published season, opened in a private window with no Google account: its photos, and a video from Drive.
