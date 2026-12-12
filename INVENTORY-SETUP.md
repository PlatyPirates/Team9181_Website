# Inventory app: setup (v1)

All files are in your local repo, uncommitted. `tsc`, `eslint` and `next build` pass.
The migration was tested on PGlite (Postgres 17 in WebAssembly) with Supabase stand-ins: permissions,
take / add / count / move, undo, search (typos, tags, `loc:` / `cat:` / `vendor:` / `low`), the parts
table with spec filters and counts, sheet and long-stock cuts, allocations, assemblies, edit requests,
receiving from Purchases, dashboard cards, history paging, the bin view, RLS and the alert queue.
It has **not** been run against the real Supabase project yet, and the pages haven't been clicked
through against real data.

Design: `design_Docs/Inventory App Design.md`.

## 1. Database
Run `supabase/migrations/0030_inventory.sql` in the Supabase SQL editor **after** 0014 (Purchases)
and 0028 (job schedule). 0029 is left for Attendance. It is safe to run more than once.

It creates the `inv_*` tables, permissions and role defaults, settings, the private `inventory`
storage bucket (photos, 5 MB, JPEG / PNG / WebP), and the search and stock functions the browser calls.
On an empty install it adds a starter category tree (Hardware, Stock, Motion, Electrical, Pneumatics,
Consumables, Tools, COTS assemblies, with spec fields) and a few locations (SHOP, B, B1–B3, RACK, ELEC).
Edit or delete them in Inventory > Settings.

It also links Purchases: when a Purchases line that's linked to an Inventory part is checked in,
the received quantity × pack size is added to the part's default location (or a RECEIVING location).

## 2. Settings (Inventory > Settings, Leads)
- Low-stock buffer: a part shows **Low** when it's within 20% (at least 1) above its minimum.
- Saw kerf (1/8 in.) and the scrap sizes used by the Cut screen.
- Alerts: one daily digest at 3 PM Chicago by default, or every cron run.
- Categories and their spec columns; locations, their codes and colors.

## 3. Permissions (Inventory > Permissions)
Students can open the app, take / add stock, allocate to builds and suggest edits. Student leaders
also edit, add and archive parts, and approve edits for their own subteam. Mentors add locations.
Leads get everything; Permissions is for Leads and the team admin. Override any one person in the People tab.

## 4. Labels
Inventory > Locations > Print labels. Labels are QR codes of normal portal links, so any phone
camera opens the part or bin. Avery 5160 (small) or 5163 (large); print at 100% scale.

## 5. Optional
- `INVENTORY_FROM_EMAIL` env var on Vercel (falls back to `TRAINING_FROM_EMAIL`, then `RECRUITING_FROM_EMAIL`).
- Low-stock alerts ride on the existing 10-minute cron (`/api/calendar/cron`); nothing new to schedule.
- Each person turns their low-stock email / phone alerts on or off under My alerts on the Inventory home page.

## Not in v1
- Alerts when an edit request is approved or declined (it shows on the Requests page).
- "Approve with changes" from the Requests page (the database function accepts changes; there's no UI yet).
- Reorder from a part straight into a pre-filled Purchases request (the link opens a blank request).
- Builds on the Calendar, and a low-stock count on the portal tile.
- QR scanning inside the page on iPhone (Safari has no BarcodeDetector): use the Camera app, or type the code.
