# Inventory App: Design Doc

Dec 11, 2026 · @9181 Platy Pirates

> Source of truth: the Claude Doc at https://claude.ai/artifact/YWjaTbVCpycoXonQh4K4ho (exported 2026-12-12). Mockup images are in `inventory-mockups/`.

## Summary

Inventory is a portal app that answers two questions in under five seconds on a phone: **how many do we have** and **where is it**. Members find a part by searching or by scanning a bin's QR label, then tap + or − to change the stock. Parts are browsed by category with filterable spec columns, like McMaster-Carr. Low stock, build allocations and purchase orders tie into the existing Purchases app, so nothing is typed twice.

v1 ships search and QR scan, the custom dashboard, the parts catalog, part detail with stock changes and build allocations, locations with labels, edit approvals, stock history, the PO page and permissions. v2 adds reorder from low stock, cycle counts and bulk import.

**Goals**

- A stock or location check takes one search or one scan, and loads fast on a weak shop Wi-Fi signal.
- Changing stock takes two taps (open part, tap + or −) and is always logged with who and why.
- Part specs are structured per category, so "10-32 × 1/2 in. socket head" can be filtered, not just searched.
- Low stock is caught early: an alert when stock is within **1 part or 20%** of the part's minimum, whichever is greater.
- Mentors can see what a build will use before it is cut, through allocations.
- Purchases stays the place where money is spent; Inventory is where parts land.

**Not goals (v1)**

- Serial-number tracking of individual items (motors, controllers). A Later idea.
- Bill-of-materials import from Onshape.
- Barcode scanning of vendor UPC codes. Members scan our own QR labels.
- Any cost accounting beyond showing the last price paid.

**Design priorities**

1. **Fast checks.** Search returns as you type; a part page shows stock and location above the fold.
2. **Phone first.** Every screen is designed at 375 px wide first, with thumb-sized buttons, then widened for desktop.
3. **Light on CPU.** Pages are thin shells, and search, filters, stock changes and live numbers go from the browser straight to Supabase, so Vercel does almost no work per visit. No heavy grid or chart libraries, and every table is paged. Details are in Keeping Vercel CPU low.

## Who does what

| Who | What they do in Inventory |
| --- | --- |
| Student | Search, scan, check stock and location, add or take stock, allocate stock to a build, favorite parts and categories, build their dashboard. Edits to a part's details go to an approver. |
| Captain / Sub-Team Lead | Everything a student does, plus create and delete parts, edit part details directly, and approve student edit requests for their subteam's categories. |
| Mentor | Everything a Sub-Team Lead does for every category, plus manage locations and print labels. |
| Lead | Everything mentors do, plus manage categories and their spec columns, settings, permissions, and undo any stock change. |
| Parent / Volunteer | Search and view stock only. Can be given more by a per-person override (e.g. a parent who runs the shop). |
| Shared shop tablet | Any logged-in member's phone works; no separate kiosk login in v1. A tablet left on the shop wall can stay signed in as a mentor's "Shop" account with stock-only rights. |

## Home page (/portal/inventory)

The home page is a search bar on top of a dashboard each person arranges for themselves.

### Search

One search box, pinned to the top of the screen on phones, with a camera button at its right end.

- **Searches as you type** (after 2 characters, 250 ms pause) across part name, part number, description, category, size, location name or code, vendor and tags. Typos are forgiven ("socket hed" still finds socket heads).
- **Each result** is one compact row: thumbnail, name, size, a location chip in that location's color, and the stock count (red when low). That row is usually the whole answer, so most checks never open the part.
- **Scoped searches** with short prefixes for power users: `loc:B3`, `cat:screws`, `vendor:rev`, `low`. Chips under the box do the same for everyone else: Category, Location, Vendor, Low stock.
- **Sizes are understood:** "10-32 1/2", "1x1 tube", "0.25 al sheet" match the structured size fields, not just the text.
- **QR camera:** the camera button opens a full-screen scanner. Scanning a part label opens that part; scanning a location label opens the bin with everything in it. Scanning a label with the phone's own camera app works too (the QR is a normal portal link).
- Enter with no match offers **Create part "…"** to people who can add parts.

### Dashboard

Under the search bar is a column of cards (two or three columns on desktop). Each person picks which cards to show and in what order with **Edit dashboard**: tap + to add a card from the list, drag the handle (or tap up/down arrows on phones) to reorder, and × to remove. Each card has a size: compact (5 rows) or tall (10 rows). The layout is saved to the person's account, so it follows them from phone to laptop.

| Card | What it shows |
| --- | --- |
| Recently viewed | The last 10 parts you opened, newest first, with stock and location. |
| Favorite parts | Parts you starred, with stock, location and a quick +/−. |
| Favorite categories | Category tiles you starred, each with its part count and how many are low. |
| Low stock | Parts at or near their minimum, most urgent first. Filter to your subteam's categories or your favorites. |
| Active purchase orders | Open orders from Purchases: vendor, PO number, items, expected date, status. Tap to open in Purchases. |
| Incoming for my parts | Ordered items that are linked to parts you favorited, with the expected date. |
| My allocations | Stock you reserved for builds, with the build name and date. |
| Recent stock changes | The last 15 moves, team-wide or yours only. |
| Pending edits | For approvers: student edit requests waiting, with a count. For students: your own requests and their status. |
| Location shortcut | One pinned bin or cabinet (e.g. "Electrical cabinet") showing everything in it. |

New members start with a default layout a Lead sets in Settings (Recently viewed, Low stock, Active purchase orders, Favorite parts). **Reset to default** is always available.

### The low-stock rule

Every part can have a minimum stock. A part is flagged when what is on hand is at or below the minimum plus a buffer, and the buffer is **1 part or 20% of the minimum, whichever is greater**:

```latex
\text{low when } \text{available} \le \text{min} + \max(1, \lceil 0.2 \times \text{min} \rceil)
```

| Minimum | Buffer | Flagged at or below |
| --- | --- | --- |
| 2 | 1 | 3 |
| 5 | 1 | 6 |
| 10 | 2 | 12 |
| 50 | 10 | 60 |

Three levels show everywhere as a colored dot and word, never color alone: **Low** (inside the buffer, amber), **Below minimum** (under the minimum, red) and **Out** (zero, red with a strike). The check uses *available* stock (on hand minus allocations), so a build that reserves the last 20 bolts raises the flag before anyone cuts. Parts with no minimum are never flagged.

When a part first becomes Low, the people who starred it and the approvers for its subteam get one alert (push or email, chosen in Profile → Notifications). It does not repeat until stock goes back above the line and drops again.

## Parts page (/portal/inventory/parts)

The Parts page works like McMaster-Carr: pick a category, then narrow a table whose columns are that category's specs.

### Step 1: categories

- A grid of category tiles, each with an icon or photo, name, part count and a low-stock count. Two tiles per row on phones, five on desktop.
- Categories nest up to three levels (Hardware → Screws → Socket head cap screws). A breadcrumb at the top steps back up.
- A star on each tile adds it to Favorite categories.
- Starting set, editable by Leads: Hardware (screws, nuts, washers, rivets, spacers), Stock (aluminum sheet, polycarbonate, tube, extrusion, shaft), Motion (bearings, gears, pulleys, belts, chain, sprockets), Electrical (motors, controllers, wire, connectors, sensors, breakers), Pneumatics, Consumables (zip ties, tape, Loctite, filament, drill bits), Tools, and COTS assemblies.

### Step 2: the parts table

Opening a leaf category shows a table of its parts. The columns are the category's own spec fields, so Socket head cap screws show Thread, Length, Material and Finish, while Aluminum sheet shows Thickness, Alloy, W and H.

- **Fixed columns:** Name, Stock (available / on hand), Location chip, and the low-stock dot. These are always first and stay on screen while the rest scroll sideways.
- **Spec columns:** defined per category by a Lead (see Data model). Each is text, number with a unit, choice list, or yes/no.
- **Sort** by tapping a column heading (tap again to reverse).
- **Filters** sit in a left panel on desktop and a **Filter** sheet on phones. Each spec column gets the filter that fits it, like McMaster-Carr's: checkboxes with counts for choice fields ("Thread: 8-32 (14), 10-32 (22), 1/4-20 (9)"), a min–max for numbers, and yes/no toggles. Choices with no matching parts are greyed out, so you never filter to an empty table.
- **Common filters** for every category: In stock only, Low stock, Consumable, Location, Vendor.
- **Column picker:** hide spec columns you don't care about; the choice is remembered per category on that device.
- **Phones:** the table becomes a card list (name, size line, stock, location chip), with sort and filter in a bottom bar. A toggle switches to a compact table for those who want it.
- Filter and sort live in the URL, so a filtered view can be shared or bookmarked ("all 10-32 screws in the blue cabinet").
- 50 rows per page, with a Load more button. **Export CSV** for the current filter (Mentors and Leads).

### New part

A **New part** button sits in the page header (and as a floating + button on phones) for people with Add parts permission. It opens the part form with the current category already picked, so its spec fields are ready. **Duplicate** on any part copies it into a new form, which is the fastest way to add the next screw length.

## Part detail (/portal/inventory/p/[code])

The part page leads with the two answers people came for, stock and location, then everything else.

### Top card (above the fold on a phone)

- Photo, name, size line ("10-32 × 1/2 in. socket head, black oxide") and a star for favorites.
- **Stock:** a large number for available, with "42 on hand · 12 allocated" underneath and the low-stock dot.
- **Location:** a color chip with the full path ("Shop › Blue cabinet › Shelf 3 › Bin B3"). Tapping it opens the bin. A part can sit in more than one place ("40 in B3, 200 in overflow tote"); each place has its own count.
- **Two big buttons:** **− Take** and **+ Add**. Each opens a small sheet with a number pad (default 1), quick chips (1, 5, 10, all), the location if there is more than one, and an optional reason chip: Used on robot, Used in build, Broken / scrap, Count fix, Received, Returned. Save takes one tap. Cut stock shows \*\*Cut\*\* instead of Take (see Cut stock below). An **Undo** toast stays for 10 seconds.
- **Set count** (in the ⋯ menu) for a recount: type the real number and the difference is logged as a Count fix.

### Attributes

The fields borrow from InvenTree's part form, trimmed to what an FRC shop uses. The edit form groups them into five sections; on phones each section is a collapsible panel, with Identity open and the rest closed, so a quick fix doesn't mean scrolling past 25 fields.

| Section | Field | Notes |
| --- | --- | --- |
| Identity | Name | Required. Short and searchable ("SHCS 10-32 × 0.5"). |
| Identity | Description | Plain text, a few lines ("Black oxide alloy steel socket head cap screw"). |
| Identity | Category | Required. Picks which spec fields and size shape appear. |
| Identity | Tags | One list that does both jobs: tags show as chips you can filter by ("swerve", "competition spares") and every tag is also a search word ("allen bolt", "cap screw"). Picked from the team's tag list or typed new. |
| Identity | Owning subteam | Optional. Routes edit approvals and low-stock alerts. |
| Specs | Size | Structured by shape (next table). Shown as one readable line. |
| Specs | Spec fields | The category's own fields (thread, material, alloy, voltage, tooth count…). |
| Specs | Units | Each, pack of N, foot, inch, sheet, roll, gram. A "pack of 100" can be counted per piece. |
| Stock | Default location | Where it normally lives. Receiving from Purchases and + Add put stock here unless another location is picked. |
| Stock | Other locations | Extra places with their own count ("200 in overflow tote"). |
| Stock | Stock | On hand, allocated and available. Only changed through Add, Take, Cut, Set count or Move, never typed in the form. |
| Stock | Minimum stock | Optional. Drives the low-stock rule. |
| Sourcing | Vendor and supplier link | Vendor from the Purchases vendor list, plus the product page link. A second vendor is allowed. |
| Sourcing | Vendor part number | Manufacturer or vendor part number. Matches Purchases lines and price history. |
| Sourcing | Price | Unit price. Defaults to the last price paid in Purchases, editable, shown with the date paid. |
| Sourcing | Other links | Datasheet, CAD (Onshape) or drawing link. |
| Flags | Component | On by default: the part can be allocated to builds and used in assemblies. Off for tools and shop equipment. |
| Flags | Assembly | The part is built from other parts (a spare swerve module, a gearbox, a wiring harness). Its page gets a **Parts list** (part + quantity) and a **Build one** button that takes those parts from stock and adds 1 assembly. |
| Flags | Virtual | Not a physical item: software licenses, CAD seats, registration vouchers. Has a count but no location, label or size. |
| Flags | Purchasable | On by default. Off for team-made parts; hides Reorder and New PO for it. |
| Flags | Made by team | Fabricated in-house (prints, machined parts). Shows the drawing link and offers **Make more** instead of Reorder. |
| Flags | Consumable | Expected to be used up (zip ties, tape, drill bits). Hidden from the "Not touched in 6 months" cleanup report. |
| Flags | Locked | Lead-only switch. A locked part's details can only be edited by Leads (stock still moves). For competition-critical spares and anything inspected. |
| Flags | Active | On by default. Off = archived (the Delete action), hidden from search and tables but kept in history. |
| — | Photos and notes | Up to 4 photos and a plain-text note ("Use blue Loctite on these"). |
| — | Label code | Short code for the QR label, e.g. **P-7K3D**. Set automatically, never changes. |

Following a part (InvenTree's Subscribed) is the star: starring a part adds it to Favorite parts and sends its low-stock and arrival alerts to you.

**Left out from InvenTree on purpose:** IPN, revisions, maximum stock and a responsible person (more fields than the team will keep up to date), Variant of and Is template (categories with spec columns cover screw lengths and sizes), Testable, Trackable (serial tracking is a Later idea) and Salable.

### Size shapes

Each category has a default shape, and a part can change it. The form shows only the fields for that shape, each with a unit (in. or mm, set per field).

| Shape | Fields | Example |
| --- | --- | --- |
| Sheet / plate | W × H × thickness | 24 × 48 × 0.125 in. polycarbonate |
| Extrusion / bar / rectangular tube | W × H × length (+ wall for tube) | 1 × 2 × 48 in., 0.0625 wall |
| Round tube / rod / shaft | Outer diameter × length (+ wall or inner diameter) | 0.5 in. hex × 36 in. |
| Fastener | Thread or diameter × length (+ head type) | 10-32 × 0.5 in. SHCS |
| Spacer / bearing / washer | ID × OD × thickness | 0.5 hex × 1.125 × 0.3125 in. |
| Gear / pulley / sprocket | Tooth count × pitch × bore | 36 T × 20 DP × 0.5 hex |
| Wire / belt / chain | Gauge or pitch × length | 12 AWG × 50 ft |
| None | No size (motors, controllers, tools) | NEO Vortex |

### Cut stock: sheets, tubes and shafts

Recommendation: track sheet goods and long stock as **pieces**, each with its own measured size, instead of as a count. The question people ask at the saw is "is there a piece big enough?", and only sizes answer it: a count can't tell one 48 × 48 in. offcut from four 24 × 24s, and a total of 30 in. of hex shaft is no help if it is three 10 in. stubs.

**How it works**

- Parts with a Sheet, Extrusion / tube or Round tube / shaft shape have **Track as pieces** on by default. The part is the material ("Polycarbonate, 1/8 in. clear"); each piece is one physical sheet or stick with its own size, location and short code (**C-41**).
- **Stock shows three numbers:** pieces ("1 full, 3 partial"), total material ("2.4 sheets", total area ÷ full-sheet area; or "142 in." of extrusion) and the largest piece ("largest 48 × 62 in.").
- **Cut** replaces Take for these parts:
  1. Enter the size you need: 22 × 34 in. of 1/8 in. polycarbonate, or 30 in. of 1/2 in. hex shaft.
  2. The app suggests the **best-fit piece**, the smallest one the cut fits in, so offcuts are used before a full sheet or stick is opened. You can pick a different one.
  3. **Long stock:** the leftover is worked out for you, minus the saw kerf (Lead setting, default 1/8 in.): a 40 in. hex shaft less 30 in. leaves 9 7/8 in.; a 48 in. 2 × 1 tube less 18 in. leaves 29 7/8 in.
  4. **Sheets:** the app draws the two straight-cut options as small pictures and you tap the one you made. Cutting 22 × 34 from a 48 × 96 sheet leaves either 26 × 34 + 48 × 62, or 22 × 62 + 26 × 96. **Other** lets you type the largest usable rectangles for an odd cut.
  5. Leftovers smaller than the scrap size (Lead setting, default 6 in. of long stock or 6 × 6 in. of sheet) are offered as **Scrap**. The rest become new pieces in the same location, and the screen shows their codes to write on with a paint marker (or print a small label).
- **Find a piece:** searching "1/8 polycarb 22x34", or the **Find piece** box on the part, lists every piece that fits, smallest first, with its location.
- **Low stock** for these parts uses total material, with the minimum set in full sheets or full lengths ("keep at least 1 sheet"). An optional "keep 1 uncut" rule flags when the last full sheet or stick is opened.
- **Receiving** a full sheet or stick from Purchases creates a full-size piece. **Allocating** to a build reserves a specific piece or a size ("18 in. of 2 × 1 tube").
- Every cut is logged like a Take: who, which piece, the cut size, the leftovers and the build.

The simpler choice, counting full sheets and sticks and keeping offcuts in one "Offcuts" part per material with a written size note, is not recommended: offcuts become unsearchable and get thrown away or ignored.

### Build allocations

An allocation reserves stock for a build before it is used, so the team sees what a build will consume.

- **Builds** are named projects with a date and subteam: "Comp bot drivetrain", "Practice bot", "Outreach demo bots". Any member can create one; a build can link to a Calendar event (e.g. a build day).
- On a part, **Allocate** asks for a build and a quantity. On a build page, **Add parts** lets you allocate many parts at once from search.
- **Available = on hand − allocated.** Low stock, the parts table and search all show available.
- When the parts are actually used, **Use allocation** turns the reservation into a Take in one tap (all or part of it). **Release** gives it back.
- If an allocation is more than is on hand, the part shows a red "Short 8 for Comp bot drivetrain" note and appears on the Low stock card, with a **Request purchase** button.
- Each build page lists its parts, allocated, used, short, and an estimated cost from part prices.

### History on the part

At the bottom, a **History** list shows every stock change for this part, newest first: date, who, +/− amount, the new total, location, reason and build. Detail edits (renamed, moved, min changed, approved edit requests) show in the same list in grey. Tap **See all** for the full log filtered to this part.

### Delete

In the ⋯ menu, for people with Delete parts permission. Deleting asks for a reason and **archives** the part: it disappears from search and tables, its history is kept, and a Lead can restore it from Settings → Archived parts. Parts with stock on hand or open allocations ask for an extra confirmation. Hard delete is Lead only and only for parts with no history (e.g. a duplicate made by mistake).

## Edits and approvals

Stock moves are open to everyone; part details are guarded. Anyone can fix a count, but a student renaming or moving a part asks first. A Locked part's details can only be edited by Leads; its stock still moves as usual.

| Action | Student | Captain / Sub-Team Lead | Mentor / Lead |
| --- | --- | --- | --- |
| Add / Take / Set count / allocate | Direct | Direct | Direct |
| Edit details (name, specs, size, location, min, price, vendor, photos) | Request, needs approval | Direct | Direct |
| Create a part | No (can suggest one, see below) | Direct | Direct |
| Delete (archive) a part | No | Direct | Direct |

### Asking

- A student opens **Edit** on a part as usual. The form is the same; the button reads **Send for approval** and asks for a short note ("Bin was relabeled to B4").
- The part shows a yellow **Edit pending** chip, and the current values stay live until it is approved.
- Students can also **Suggest a part** from a search with no result. It goes into the same queue as a new-part request.
- A student can withdraw a request until it is decided. One open request per part per person.

### Approving

- Requests go to **Inventory → Requests**, with a count badge, and to the Pending edits dashboard card.
- Each request shows only the fields that changed, old and new side by side, plus the note and a photo if attached.
- **Approve**, **Approve with changes** (edit before saving) or **Decline** with a note. The student gets an alert either way.
- Routing: requests go to approvers for the part's owning subteam (Captains and Sub-Team Leads of that subteam, and mentors); parts without a subteam go to all mentors and Leads. Alerts can be a daily digest, like Training sign-offs.
- If the part changed after the request was made, the approver sees a "Changed since requested" warning on the affected fields.
- Every approved edit is written to the part's history with who asked and who approved.

## Stock history (/portal/inventory/history)

One log of every stock change across the team, newest first, so a missing box of bolts can be traced in a minute.

- **Columns:** When, Who, Part (with size line), Change (+12 / −4 in green / red), New total, Location, Reason, Build, Source (app, scan, received from Purchases, approved edit, undo).
- **Filters:** date range, person, category, location, reason, build, and "Takes only" / "Adds only". On phones the rows become two-line cards and filters move to a sheet.
- **Detail edits** (renames, moves, minimum changes, archives) appear in the same log when "Show detail edits" is on.
- **Undo:** mentors and Leads can reverse a stock change from its row. The reversal is a new opposite row, so the log is never rewritten.
- **CSV export** of the current filter.
- 50 rows per page with Load more. The log is never trimmed; older rows stay for season reports.

## Purchase orders (/portal/inventory/orders)

The PO page is an inventory-shaped view of the orders that already live in Purchases. Purchases stays the one place where money is requested, approved, ordered and received; Inventory reads those records and links parts to them, so there is no second PO system to keep in sync.

### The list

- **One row per Purchases request**, grouped under its order once one is placed. Columns: Request #, Title, Vendor, PO / order number, Items (count, expandable), Total, Status (Submitted, Approved, Ordered, Received), Placed on, Expected on, Requested by, Subteam, and **Linked parts** (how many lines are tied to inventory parts).
- **Sort** by any column. **Filter** by status (default: everything not yet received), vendor, subteam, date range, "has linked parts" and "mine".
- Expanding a row shows its lines: name, part number, qty, received so far, and the linked inventory part (or **Link part** to pick or create one).
- What people can see follows Purchases permissions: someone without Purchases "See all" sees only their own requests.
- On phones each row is a card: vendor, PO number, status chip, expected date, item count.

### New PO

**New PO** opens the Purchases new-request form, prefilled from Inventory:

- From the PO page: blank, with the vendor picker first.
- From a part or the Low stock card (**Reorder**): the part's vendor, name, part number, supplier URL, last price, and a suggested quantity that brings available stock back to minimum + buffer (rounded up to the pack size). Several low parts from one vendor can go on one request.
- From a build with shortages: one line per short part.

Each prefilled line carries the part's id in `pur_lines.inventory_item_id` (the column is already reserved in the Purchases migration), so the link exists from the start. The request then follows normal Purchases approval.

### When it arrives

Receiving stays in Purchases (Receiving tab, `pur_receive`). For each received line linked to a part, Inventory adds the received quantity to stock, logged as **Received from PO #1234**, into the part's default location. The receiver can pick another location from the receiving screen. Lines with no linked part show a **Link to inventory** prompt on the receiving screen, with search and "Create part from this line". Damaged or wrong items (Purchases conditions) are not added.

## Locations, labels and QR codes

Locations are a tree with a color at each level, so "blue cabinet, shelf 3, bin B3" is something you can see from across the shop.

### The location tree

- Levels are free-form but usually **Area › Cabinet or rack › Shelf or drawer › Bin**, e.g. Shop › Blue cabinet › Shelf 3 › B3. Off-site places work too ("Trailer", "Mentor garage", "Comp tote 2").
- Each location has a **name**, a short **code** (B3), a **color** from a fixed palette of 10 that read well on labels and in both portal themes, and an optional photo ("what the cabinet looks like").
- A bin inherits its cabinet's color unless it sets its own. The chip shows the color swatch **and** the code, so color-blind members never rely on color alone.
- **Locations page** (/portal/inventory/locations): the tree, with part counts. Opening a location lists everything in it (and below it), sortable like the parts table. Moving a whole bin to another shelf moves all its parts in one step.
- **Move stock** between locations from a part ("move 20 from B3 to Comp tote 2"), logged as a move, not a take and add.

### Labels and QR

- Every part and location has a short label code (parts **P-7K3D**, locations **L-B3**). The QR encodes a normal portal URL: `team9181.org/portal/inventory/p/P-7K3D` or `/l/L-B3`. A phone camera opens it directly; the in-app scanner reads it without leaving the page.
- **Print labels** from a part, a location, or a multi-select in any table. Layouts: 1 × 2.625 in. (Avery 5160 sheets, 30 per page), 2 × 1 in. thermal (Dymo / Brother), and a large bin-front card. Each label shows the QR, name, size line, location code and the color band.
- Labels are a printable page of plain HTML, with the QR codes drawn as SVG in the browser. There is no PDF library and no server rendering.
- Scanning a location label opens the bin view with a **Take** / **Add** button next to each part, which makes counting a bin fast.
- Reprinting a label never changes its code, so old labels keep working.

## Permissions, admin and settings

Same model as Finances, Purchases and Training: role defaults plus per-person overrides (with an optional expiry date) set by a Lead in Inventory → Permissions, enforced in RLS through an `inv_can(perm)` helper. Team Admins pass every check. Everyone in the portal can open Inventory; the current Lead-only "Coming soon" gate is removed.

| Permission | Lead | Mentor | Captain / Sub-Team Lead | Student | Parent / Volunteer |
| --- | --- | --- | --- | --- | --- |
| View parts, stock, locations, history | Yes | Yes | Yes | Yes | Yes |
| Change stock (add, take, set count, move) | Yes | Yes | Yes | Yes | Override |
| Allocate to builds, create builds | Yes | Yes | Yes | Yes | No |
| Request detail edits | Yes | Yes | Yes | Yes | No |
| Edit part details directly | Yes | Yes | Yes | No | No |
| Add parts | Yes | Yes | Yes | No | No |
| Delete (archive) parts | Yes | Yes | Yes | No | No |
| Approve edit requests | Yes | Yes | Own subteam | No | No |
| Manage locations, print labels | Yes | Yes | Override | No | No |
| Undo others' stock changes | Yes | Yes | No | No | No |
| Manage categories and spec fields | Yes | Override | No | No | No |
| Export CSV | Yes | Yes | No | No | No |
| Settings and permissions | Yes | No | No | No | No |

Role keys match Purchases (`student`, `student_leader`, `mentor`, `mentor_business`, `parent`, `lead`, `lead_finance`, `team_admin`). The PO page uses the person's Purchases permissions, not Inventory's.

### Permissions page (/portal/inventory/admin/access)

The same **PermGrids** component Purchases uses: a Roles tab (role × permission checkboxes) and a People tab (search a person, see their effective permissions, set allow or deny overrides with a note and expiry). Good for "this student runs the electrical cabinet this season": give them Edit part details and Manage locations until June.

### Settings (/portal/inventory/admin/settings)

- **Low stock:** buffer rule (default 1 part or 20%, whichever is greater), who gets alerts, daily digest (default) or every 10 minutes.
- **Dashboard:** the default card layout for new members.
- **Categories:** tree editor, icons, default size shape, and spec fields per category (name, type, unit, choices, required, shown in table).
- **Locations:** color palette names, label sizes.
- **Approvals:** require approval for student detail edits (on), routing by subteam (on), digest time.
- **Archived parts:** restore or hard-delete.
- **Subteams:** read from Purchases settings, so the list is kept in one place.

## Performance and mobile

The app is built to feel instant on a mid-range phone over shop Wi-Fi and to keep both the phone and the database cool.

### Keeping Vercel CPU low

The site is billed for Vercel Active CPU (the Hobby plan has about 4 hours a month for the whole site), and Inventory is the portal app people will open most often, many times per build day. So Inventory follows the same rule as Attendance: **Vercel serves the page once; everything that repeats goes from the browser straight to Supabase.** Waiting on the database does not count as Active CPU, but rendering pages and running code does, so the goal is fewer server renders, not faster queries.

| What | Where it runs | Vercel CPU |
| --- | --- | --- |
| Every Inventory page (Home, Parts, part detail, History, Orders, Locations) | A thin shell (header, tab bar, skeleton rows). The portal layout checks the session, so like every portal app the first full load is one small server render; moving between Inventory pages renders only the tiny page shell, with no database reads. The part page reads its code from the URL in the browser, so `/p/[code]` is one shell for every part. | One small render on a full load; a few milliseconds per page change |
| Search as you type and QR lookups | Browser calls the `inv_search` RPC on Supabase (250 ms pause, previous request cancelled) | None |
| Parts table: filter, sort, Load more, filter counts | Browser calls `inv_parts_page` and `inv_filter_counts`. Filters stay in the URL with `history.replaceState`, so a filtered list can still be shared | None |
| Part detail numbers: stock by location, pieces, allocations, last 10 history rows | One RPC, `inv_part_view(code)`, which also records the Recently viewed entry | None |
| Take, Add, Set count, Move, Cut, Allocate, Build one | Browser calls `inv_move` (or `inv_cut`, `inv_allocate`, `inv_build_assembly`). These run as security-definer functions with permission checks, and the screen updates from the RPC's reply | None |
| Dashboard | One RPC, `inv_dashboard()`, returns every card on the person's layout in a single round trip. Editing the layout writes `inv_dashboards` directly | None |
| Favorites, recent views, dashboard layout | Direct table writes protected by RLS | None |
| Category tree, spec fields, location tree, colors | `inv_catalog()` loaded once and kept in the browser's local storage with a version number. A Lead's edit bumps the version, and the browser reloads it on the next visit | None |
| History page, Orders page, CSV export | Browser queries with keyset paging. The CSV is built in the browser from the current filter | None |
| QR labels and printing | The QR SVG is drawn in the browser and printed with print CSS | None |
| Photos | Resized in the browser (1600 px plus a 160 px thumbnail) and uploaded straight to Supabase Storage. Lists show the thumbnail URL with no Next.js image optimization | None |
| Edit requests, approvals, new part, delete, settings, permissions | Server actions, because they are rare and benefit from server-side checks | Small, on demand |
| Low-stock alerts | A Postgres trigger adds a row to a small `inv_alerts` queue when a part's level changes. The existing cron sends what is queued, once a day by default (the `claim_daily_job` pattern Training uses), with an "every 10 minutes" switch in Settings | One short cron run a day |
| Receiving from Purchases | A Postgres trigger on `pur_lines`; no extra Vercel work beyond Purchases' own receive | None added |

**Rules for the build**

- No Inventory page reads cookies, `params` or `searchParams` on the server to fetch data. Pages stay thin shells; the browser fetches with the signed-in Supabase client, and RLS through `inv_can()` decides what comes back. Permission-dependent buttons come from `inv_my_perms()`, kept in session storage.
- Never use `prefetch={true}` or `"navigation"` on part rows, cards or search results. Each one wakes a server per visible link. The default `<Link>` only loads the route's shell, which is static and the same for every part.
- No `revalidatePath` or `updateTag` after stock changes, and no server actions or route handlers in the stock, search or scan path.
- No polling and no Realtime in v1. Numbers refresh when a page opens, when the tab comes back into view, and from each RPC's reply.
- Do not rely on `"use cache"` to save CPU at runtime. On Vercel its in-memory entries are not shared between instances, so a cached part page can still re-render. Thin shells plus browser data keep each render tiny.
- Keep every RPC returning only what the screen shows (20 search results, 50 table rows, 10 history rows), so the browser has little to parse on older phones.

**Rough estimate:** a build day with 20 people, 400 page opens, 600 searches and 300 stock changes costs Vercel only the session check on the 400 page opens (a few milliseconds each), a few approvals, and one cron run: about a few seconds of Active CPU for the day. The same day built with server-rendered pages and server actions would be roughly 1,300 renders and actions at 20 to 80 ms each, or about 1 to 2 minutes a day, which adds up to most of the free plan over a build season. Supabase's free tier handles the load easily.

### On the phone

- **Thin page shells.** Each page arrives with its layout and skeleton rows (the Inventory layout checks the member once and stays mounted), and the data fills in from Supabase. The client code stays small: plain fetches and lists, with no state or data-grid library.
- **No heavy libraries.** No data-grid, chart or PDF library. Tables are plain HTML with CSS sticky columns; sort and filter live in the URL, so a filtered list can be shared, but the browser reads them and fetches the rows.
- **Scanner loads only when tapped.** It uses the browser's built-in `BarcodeDetector` where available (Chrome and Android). On iPhone Safari, a small QR decoder (about 40 KB) is loaded on first use and scans at most 5 frames a second from a 640 px video, then the camera stops as soon as a code is read.
- **Search** waits 250 ms after typing stops, cancels the previous request, and asks Supabase for 20 results straight from the browser. Results show text first; thumbnails are 64 px and lazy-loaded.
- **Photos** are resized in the browser to 1600 px, with a 160 px thumbnail, and uploaded straight to Supabase Storage. Lists show the thumbnail.
- **No polling and no Realtime** in v1. Pages read fresh data on load; after a stock change, only that part's numbers update. Two people changing the same part at once is safe because changes are adds and takes, not overwrites.
- **Thumb-friendly:** buttons at least 44 px, the + / − and scan buttons in the bottom third of the screen, and no hover-only controls.

### In the database

- **Search** is one RPC that uses `pg_trgm` (already turned on by the Purchases price-history migration) over a generated search text column with a GIN index. Size fields are stored as numbers, so "1/2 in." filters are plain indexed comparisons.
- **Stock totals** are kept on the part row by a trigger on the stock-moves table, so reading stock never sums the whole history.
- **Low stock** is a generated flag on the part row (from available and minimum), indexed, so the Low stock card is one cheap query.
- **Filter counts** ("10-32 (22)") come from one grouped query per category page, limited to that category's parts.
- **Category spec fields** change rarely, so the browser keeps them, along with the category and location trees, in local storage with a version number. It reloads them only after a Lead edits them.
- **Paging** everywhere: 50 rows per page, keyset paging on history so old pages stay fast.

## Data model

v1 is one migration, `0030_inventory.sql` (0029 is reserved for Attendance). All tables are prefixed `inv_`, RLS is on every table through `inv_can()`, and stock only changes through security-definer functions that write the ledger.

| Table | Key columns | Notes |
| --- | --- | --- |
| inv_categories | id, parent_id, name, icon, sort, default_shape, fields jsonb, subteam, archived_at | `fields` = ordered list of spec fields: key, label, type (text / number / choice / bool), unit, choices, required, in_table. |
| inv_parts | id, code, name, description, category_id, shape, size jsonb, size_a, size_b, size_c (numbers, inches), specs jsonb, part_no, vendor_id, vendor2_id, url, unit, pack_qty, price, price_on, links jsonb, default_location_id, min_qty, track_pieces, is_component, is_assembly, is_virtual, purchasable, made_in_house, consumable, locked, subteam, tags text[], notes, on_hand, allocated, available (generated), low_level (generated: ok / low / below / out), search_text (generated), archived_at, created_by, updated_at | `on_hand` and `allocated` kept by triggers. GIN trigram index on `search_text`, GIN on `specs`. Vendors reference `pur_vendors`. |
| inv_part_stock | part_id, location_id, qty | Count per location; the part's `on_hand` is the sum. |
| inv_locations | id, parent_id, code, name, color, photo_path, sort, archived_at | Tree; color inherited when null. |
| inv_moves | id, part_id, location_id, qty (signed), kind (add / take / count / move / receive / use / undo), reason, build_id, pur_line_id, undoes_id, actor_id, at | The stock ledger. Never updated or deleted; undo writes an opposite row. |
| inv_builds | id, name, subteam, event_id (Calendar), due_on, status (open / done), created_by | Builds for allocations. |
| inv_allocations | id, build_id, part_id, qty, used_qty, created_by, created_at | Available = on hand − sum(qty − used_qty). |
| inv_edit_requests | id, part_id (null = new part), changes jsonb, base jsonb, note, status (pending / approved / declined / withdrawn), requested_by, decided_by, decided_at, decision_note | `inv_apply_edit()` applies it and writes the part log. |
| inv_part_log | id, part_id, action, changes jsonb, actor_id, request_id, at | Detail-edit history (renames, moves, min changes, archive). |
| inv_files | id, part_id, path, kind (photo / datasheet), sort | Private `inventory` Storage bucket. |
| inv_favorites | member_id, part_id or category_id | Stars. |
| inv_recent | member_id, part_id, viewed_at | Last 20 per member, trimmed on insert. |
| inv_dashboards | member_id, cards jsonb | Ordered list of card type, size and options. |
| inv_settings | single row | Low-stock buffer, default dashboard, approvals, label sizes. |
| inv_perms / inv_role_defaults / inv_perm_overrides | Same shape as the `pur_` tables | Permission grid. |
| inv_pieces | id, part_id, code, location_id, len, width (null for long stock), full_size bool, parent_id, status (stock / allocated / scrap / used), build_id, created_by, created_at | Cut stock. A cut marks the piece used and adds its leftovers as children. Part totals (area or length) kept by trigger. Index on (part_id, status, len, width) for best fit. |
| inv_assembly_items | assembly_id, part_id, qty, note | Parts list for Assembly parts. Build one runs inv_build_assembly(), which takes each line and adds 1 assembly in one transaction. |

Functions:

- `inv_move(part, location, qty, kind, reason, build)` the only way stock changes; checks permissions, writes `inv_moves`, updates counts.
- `inv_search(q, filters, limit)` returns ranked parts for the search box and scanner.
- `inv_low_threshold(min)` = min + greatest(1, ceil(0.2 × min)), used by the generated `low_level` column and the settings preview.
- `inv_filter_counts(category, filters)` returns the per-choice counts for the filter panel. The pages also read through inv_parts_page, inv_part_view, inv_dashboard, inv_catalog and inv_my_perms (see Keeping Vercel CPU low).
- A trigger on `pur_lines` (after `pur_receive` sets `qty_received`) calls `inv_move(…, 'receive')` for the newly received quantity when `inventory_item_id` is set. The existing column gets a foreign key to `inv_parts` in this migration.
- Low-stock alerts ride on the existing nightly and 10-minute cron (`/api/calendar/cron`). The cron only sends what Postgres has already queued in inv_alerts, so a stock change never calls Vercel. It sends a daily digest by default, with an every-10-minutes switch.

## Interactions with other apps

| App | How Inventory connects |
| --- | --- |
| Purchases | PO page reads requests, orders and lines. New PO and Reorder open the Purchases request form prefilled. Receiving a linked line adds stock. Vendors, subteams and last price paid come from Purchases. A request line shows "12 in stock" when it matches a part. |
| Calendar | A build can link to a build-day event. Event popover shows that build's allocations and shortages. |
| Training | Later: a hands-on task can require a tool or part (e.g. "Rivet gun training" lists the rivet gun's location). |
| Profile | New alert kinds in Profile → Notifications: part low stock (favorites and approvers), edit request decided, new edit request (approvers), ordered part arrived. |
| Attendance | None in v1. Later: the shop log can mention parts used. |
| Portal dashboard | The Inventory tile loses its "soon" flag (`lib/portal-apps.ts`) and shows the low-stock count, loaded in the browser after the portal page appears so the portal home does no extra server work. The current Lead-only stub at `app/portal/inventory/page.tsx` is replaced. |

## Build phases

| Phase | Contents |
| --- | --- |
| v1 | Categories with spec fields, parts with size shapes, cut stock tracked as pieces, assemblies with Build one, locations and colors, search with typo tolerance, QR scanner, part detail with Add / Take / Set count / Move, build allocations, custom dashboard (all cards), low-stock rule and alerts, edit requests and approval queue, stock history page, PO page reading Purchases, New PO / Reorder prefill, receiving adds stock, label printing, permissions and settings. Migration 0030. |
| v1.1 | Bulk import from CSV (or a Google Sheet export), bulk edit in the parts table, "Not touched in 6 months" cleanup report. |
| v2 | Cycle counts (count one location at a time with a guided list), reorder suggestions grouped by vendor, nesting several cuts on one sheet, offline-tolerant Take (queued when Wi-Fi drops). |
| Later | Serial-number tracking for motors and controllers (hours, condition), Onshape BOM import into a build, competition pit kit checklists, tool checkout. |

Suggested v1 build order: categories + parts + locations → part detail and stock moves → search and scanner → parts table filters → history → edit requests → dashboard → allocations → Purchases link (PO page, prefill, receiving) → labels → admin polish.

## Look and feel

Inventory looks like every other portal app: it uses the portal theme tokens only, so it follows the person's theme choice (Parchment, Heritage or Dark) with no colors of its own.

| Element | Token or style | Heritage example |
| --- | --- | --- |
| Page background | `--p-bg` (+ wallpaper in Heritage) | Maroon #3f0f1a with the gold damask pattern |
| Cards, stat tiles, sheets | `--p-surface` with `.portal-surface` text | Cream #f6ead1, maroon text |
| Primary button (+ Add, Save, New part) | `--p-cta-bg` / `--p-cta-text` | Gold #c9a24b, maroon text |
| Secondary button (− Take, Cancel) | Outline in `--p-border-strong` | Maroon outline on cream |
| Links, active tab | `--p-accent`; current tab is a gold pill | Gold #e0c377 on maroon |
| Low stock | `--p-hint-bg` / `--p-hint-border` chip + dot | Gold-tinted "Low" chip |
| Below minimum, Out | `--p-error-*` chip + dot | Red-tinted chip |
| Inputs | `--p-input-bg` | Cream fields, dark text |

- **Type:** page titles and card titles in Fraunces (the display font), body text in Work Sans, and small uppercase labels in IBM Plex Mono: the "INV · PARTS" eyebrow, the tab bar, table column headings and stat tile labels.
- **Page header:** same pattern as Attendance and Purchases: eyebrow, title, one-line subtitle, then the app's tab bar (Home, Parts, Locations, History, Orders, Requests, then Admin: Permissions, Settings) with the current tab as a gold pill. Only phones get the bottom nav (below).
- **Stat tiles** (on Home and a part's stock card) are the same cream tiles as My hours: mono label, big Fraunces number, faint subline.
- **Location colors** are the one place Inventory adds color: a fixed palette of 10 swatches, each with a light and dark variant, tested to read on cream, maroon and near-black. The chip always shows the code in text too.
- The app's portal tile keeps its teal (#0f766e) like the other apps' tile colors; inside the app, the theme accent is used, not teal.

### Desktop and phone

Desktop (768 px and wider) looks like Purchases, Training and Attendance; phones get an app-like layout built for one hand. Both are the same pages and URLs, switched by screen width.

|  | Desktop and tablet (768 px and up) | Phone (under 768 px) |
| --- | --- | --- |
| Navigation | The app's tab bar under the page header (same component pattern as Purchases' tab bar), Admin tabs after a small "Admin" label, request counts as red badges. The portal sidebar and header stay. | Fixed bottom nav: Home, Parts, Scan, History, Orders. Locations, Requests and Admin sit under a "More" menu at the top right. |
| Search | Search box with the QR button at the right end of the page header. | Search bar pinned under the title; the Scan tab opens the camera too. |
| Home | Dashboard cards in a 2 or 3 column grid, stat tiles across the top like My hours. | One column of cards. |
| Parts | Filter panel on the left, the spec-column table on the right with sticky Name, Stock and Location columns. | Card list; sort and filter open as bottom sheets. |
| Part detail | Two columns: stock, location, Take / Add and allocations on the left; details, specs and history on the right. | One column in that same order. |
| Tables (History, Orders, Requests) | Full tables with mono column headings, like the Sessions table in Attendance. | Two-line cards. |
| New part, + Add | Buttons in the page header and on the card. | Floating + button and full-width buttons. |

## Layout mockups

Layouts in the Heritage theme, drawn with the portal's own colors and fonts; names and numbers are made up. Parchment and Dark use the same layouts with their tokens. The first three show phones; the fourth shows desktop, which keeps the header and tab bar of the other portal apps.

### 1. Home and part detail

![Home with a custom dashboard and the part detail page, Heritage theme](inventory-mockups/home-part.png)

The search bar and scan button stay at the top of Home; everything under them is the person's own card layout. On the part page, available stock, the low-stock state and the color-coded location are all above the Take and Add buttons.

### 2. Parts and purchase orders

![Parts in one category and the purchase orders list, Heritage theme](inventory-mockups/parts-orders.png)

On phones a category's table becomes cards with sort and filter buttons, active filters as removable chips, and a floating New part button. The orders list is read from Purchases; an expanded order shows its lines and which are linked to inventory parts. On desktop the parts cards become a table with the category's spec columns and a filter panel on the left.

### 3. Cut stock

![Cutting a sheet and cutting long stock, Heritage theme](inventory-mockups/cut-stock.png)

Left: a 22 × 34 in. cut is matched to the smallest offcut it fits, and the two straight-cut options show what each leaves. Right: 30 in. of hex shaft comes from the 33 1/2 in. piece, and the 3 3/8 in. leftover is under the scrap size.

### 4. Desktop: Parts

![Desktop Parts page with the app tab bar, filter panel and spec-column table, Heritage theme](inventory-mockups/desktop-parts.png)

Desktop uses the same header, tab bar and table style as Purchases and Attendance: eyebrow, title, the tab bar with the current tab as a gold pill and Admin tabs after a label, then a cream filter panel beside a full table with mono column headings. Search and New part sit in the header; there is no bottom nav.

## Open questions

Each row has the default this doc assumes. Type your answer in the last column, or leave it blank to accept the default.

| # | Question | Proposed default | Your answer |
| --- | --- | --- | --- |
| 1 | Should the PO page read Purchases orders, or be a separate PO system in Inventory? | Read Purchases; New PO opens the Purchases form prefilled |  |
| 2 | Does receiving in Purchases add stock automatically? | Yes, for lines linked to a part, into its default location |  |
| 3 | Low-stock buffer: 1 part or 20% of minimum, whichever is greater, measured on available (on hand − allocated)? | Yes, on available |  |
| 4 | Can plain students change stock (add, take, set count) without approval? | Yes, logged; only detail edits need approval |  |
| 5 | Who approves student edit requests? | Mentors and Leads; Captains / Sub-Team Leads for their subteam's parts |  |
| 6 | Do Captains count as Sub-Team Leads for adding and deleting parts? | Yes |  |
| 7 | Can parents and volunteers change stock? | View only; override per person |  |
| 8 | Delete: archive (restorable) or remove for good? | Archive; hard delete Lead only, for parts with no history |  |
| 9 | Units: inches, millimeters, or both? | Per field; inches default, mm accepted and shown as entered |  |
| 10 | Label printer and stock to design for? | Avery 5160 sheets and 2 × 1 in. thermal |  |
| 11 | Does a shop tablet need its own login, like the Attendance kiosk? | No; a mentor-owned "Shop" account with stock-only rights |  |
| 12 | Should part prices be visible to students? | Yes, last price paid (Purchases already shows prices to everyone in it) |  |
| 13 | Should low-stock alerts go to favorites and subteam approvers, or to one inventory owner? | Favorites + subteam approvers; Lead can add named people |  |
| 14 | Starting data: bulk import an existing spreadsheet in v1? | v1.1; v1 starts with manual entry plus Duplicate |  |
| 15 | Assemblies: is a parts list with Build one enough, or are versioned bills of materials and build orders needed? | Parts list and Build one in v1; build orders Later |  |
| 16 | Cut stock: track sheets, tubes and shafts as individual measured pieces? | Yes, with best-fit suggestions; scrap below 6 in. (long stock) or 6 × 6 in. (sheet) |  |
