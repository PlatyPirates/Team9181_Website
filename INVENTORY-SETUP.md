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
Run `supabase/migrations/0038_inventory.sql` in the Supabase SQL editor **after** 0014 (Purchases)
and 0028 (job schedule). It is safe to run more than once.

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

**Label-maker tape** (Brother PT-P710BT or another 180 dpi P-touch, 18 or 24 mm TZe tape), in the same Label size list:
- **Bin strip**: QR, part number, location at the right edge, description under it. 70 mm long by default. On 18 mm
  tape it fits the 3 x 3/4 in. label slot of a Uline S-13396 bin; 24 mm is too tall for the slot and sticks on the front.
- **Mini part label**: QR only, or QR with the part number sideways next to it.

**Download PNG** is drawn at the printer's own 180 dpi, one pixel per printed dot. In P-touch Editor pick the tape width,
insert the image and keep it at full tape height. **Print** opens the browser's print window with a page per label: pick the
Brother printer, the tape width, 100% scale, no margins. Printers with another dpi (PT-P900 family, 360) still work.
On tape the QR link leaves out the IPN and name to keep the QR squares big; it opens the same part page.

## 5. Optional
- `INVENTORY_FROM_EMAIL` env var on Vercel (falls back to `TRAINING_FROM_EMAIL`, then `RECRUITING_FROM_EMAIL`).
- Low-stock alerts ride on the existing background job (`/api/calendar/cron`, on the Lead's schedule); nothing new to schedule.
- Each person turns their low-stock email / phone alerts on or off under My alerts on the Inventory home page.

## Not in v1
- Alerts when an edit request is approved or declined (it shows on the Requests page).
- "Approve with changes" from the Requests page (the database function accepts changes; there's no UI yet).
- Reorder from a part straight into a pre-filled Purchases request (the link opens a blank request).
- Builds on the Calendar, and a low-stock count on the portal tile.
- (Fixed in v1.1) QR scanning inside the page on iPhone.

## v1.1: IPN, barcodes and the scanner (2026-12-13)
1. Run `npm install` (adds `@zxing/browser` and `@zxing/library`, the camera reader for iPhone and Firefox; it only downloads when the camera opens).
2. Run `supabase/migrations/0042_inventory_codes.sql` in the Supabase SQL editor (after 0038). Safe to run again.
   It also fixes Inventory search on databases where pg_trgm lives in the `extensions` schema.
3. Check the abbreviations in Inventory > Settings > Categories. The migration gives every category the first
   3 letters of its name (Fasteners FAS, Wheels WHE, ...), or a close variant when two would clash (Motors MOT, Motion MOI).
   Change any of them in the box on each category row (Enter saves) or in the category's Edit sheet.
   New categories get their default the same way.

**IPN** = the category abbreviation (3 letters or numbers, like `FAS` or `3DP`; numbers need `0127_ipn_code_numbers.sql`) - the number typed on the part: `FAS-M3X10`. Abbreviations are unique.
A category with no abbreviation uses the nearest category above it that has one.
Full IPNs must be unique (the form checks as you type). Changing an abbreviation renames the IPNs under it.

**Part page > Codes** (also in the create / edit form): the part's QR code (SVG / PNG / Print / label sheet).
By default it's a link to the part on www.team9181.org with the IPN and name in it, so any phone camera opens the
part (after signing in) and the Scan page reads it too. The link uses the permanent part code (P-XXXX), so printed
labels keep working if an IPN changes. Under **QR holds**, "Portal link only" leaves out the IPN and name
so the squares are bigger and easier to read, and "Plain text" holds just the IPN and name, for other scanner apps.
**+ Barcode / QR** links the codes already on the packaging (scan with the camera, type, or use a USB scanner).
Linking needs Edit parts.

**Scan** (bottom bar on phones, tab on desktop): reads QR and barcodes (UPC/EAN, Code 128/39/93, ITF, Data Matrix, PDF417)
on every phone. A part code, IPN, linked code, piece or bin opens it; an unknown code offers **Create new part**
(the code is linked to it) or **Link to existing part**. Labels: "Part QR holds" picks the portal link with the
IPN and name (default), only the link, or plain text. The camera has zoom buttons, and **Switch lens** on phones with more than one
back lens: if a code is blurry up close, hold the phone farther away and zoom in. The phone remembers the lens you pick.

## v1.2: new-part suggestions and size field names (2026-12-21)
1. Run `supabase/migrations/0055_inventory_size_labels.sql` in the Supabase SQL editor (after 0042). Safe to run again.
   Until it runs, saving a category in Settings fails with a "size_labels" column error.
2. Run `supabase/migrations/0056_inventory_merge_size_specs.sql` (after 0055). Safe to run again. It removes the
   duplicates between size and spec fields in every category: a spec field that is a size (same key, or a name that
   means it: Diameter = OD, Bore = ID, Width = Thickness on spacers, Thread / Length on screws) becomes that size's
   **size column**. Parts enter it once, in the size; the column still shows in the Parts table, filters and sort.
   The size takes the spec's name when it differs (Wheels: OD → Diameter), and values typed into the spec move into
   the part's size when the size is empty. Spec fields in other units (mm) are left alone. The SQL editor's notices
   list what moved.
3. From then on, saving a category in Settings does the same for that category, so new duplicates can't appear.
   Settings marks each such spec field "Size column". Rename sizes under "Size field names".

**New part** fills in the name, description, IPN number and tags from the category, size and specs, following the
pattern of the newest parts in that category (generic rules when it has none). Typing in a field keeps what you
typed; "Use suggestion" puts the suggestion back. Edit and Duplicate don't suggest.

## v1.3: cut lists for builds, and adding parts from a build (2026-12-23)
1. Run `supabase/migrations/0094_inventory_cut_allocations.sql` in the Supabase SQL editor (after 0042). Safe to run
   again. Until it runs, "Pieces to cut" and the build page fail with a missing column / function error.
2. Run `supabase/migrations/0095_inventory_edit_allocation.sql` (after 0094). Safe to run again.

**Cut stock** (sheets, extrusion, tube) can be reserved as a list of pieces: Allocate → **Pieces to cut** →
"4 × 22 in.". It reserves what that takes from full lengths, with the saw kerf (Settings): two 22 in. pieces fit in
a 48 in. length, so 4 pieces reserve 2 lengths and 3 reserve 1.5. **Full lengths** still reserves a plain number.
A **Cut** for a build counts against it: one piece off a matching cut list (same size; sheets either way round), or
the stock used off a plain allocation. No more releasing by hand after cutting. The Cut sheet shows open cut lists;
tap one to fill in the size and build.

**Build page**: **+ Add part** searches the catalog and reserves the picked part for that build. Cut-stock rows
have a **✂ Cut** button that opens the cut with the size and build filled in.

**Changing a reservation**: **Edit** on a build line (build page, or "Allocated to builds" on the part page) sets
the amount, or a cut list's number of pieces. It can't go below what's already used or cut. Reserving the same part
for the same build again adds to the open line (same piece size for cut lists) instead of making a second line.
