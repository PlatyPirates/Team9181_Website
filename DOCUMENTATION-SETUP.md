# Documentation setup

Documentation replaces the "Coming soon" placeholder at `/portal/documentation`. Design doc: `design_Docs/Documentation App Design.md`.

## 1. Database

Run `supabase/migrations/0084_documentation.sql` in the Supabase SQL editor, after 0083. It is safe to run twice.
**Run it before the new code goes live**: until then the Documentation pages only show an error.

If you ever run 0044, 0066 or 0075 again, run 0084 again after it. They share the function that decides who may open uploaded files.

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

## 3. Copies in Drive (Admin → Settings)

Pick where copies of portal pages go. Nothing is copied until you do.

- **Pages everyone can see:** a folder in Team 9181.
- **Pages only some people can see:** a folder in Team 9181 Leadership.

The app makes a "Portal copies" folder in each. Copies go one way, and a list of every doc is saved there once a week.

## 4. Who can do what (defaults, change in Admin → Permissions)

| Role | Default |
|---|---|
| Students | Search, read, star, write pages, add links and photos, edit their own |
| Sub-Team Leads | Also edit docs in their own sub-teams |
| Team Captains, mentors | Also check docs, and edit any doc's labels, topics and the Inbox |
| Leads | Everything, including folders, settings, website approval and permissions |
| Parents | Nothing, until a Lead turns on Open Documentation |

"OK to share" on photos uses the Team Events permission. "Show on website" is separate, and nothing is public until the season pages are built.

## 5. Check these with the real accounts

Testing used a stand-in for Google Drive and for Supabase, so try these once:

- Look now on the real drives, including Team 9181 Leadership.
- Opening and editing a Google Doc inside a page, on a school computer, an iPad and a phone. If Google won't sign in there, **Open in Google** is beside it.
- **Get access** as a student who isn't a member of the Shared drive.
- Uploading a photo in Media, and a picture in a page.
- A page's copy showing up in Drive.
