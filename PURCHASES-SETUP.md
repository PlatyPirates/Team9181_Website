# Purchases app: setup (v1)

All files are written into your local repo, uncommitted. `tsc`, `eslint` and `next build` pass.
The database migration was tested on a local Postgres with a scenario run (submit, approve, order,
receive, two-approver buy with Finance sign-off, pay back, emergency buy, overrun, send back, cancel).

## 1. Database
Run `supabase/migrations/0014_purchases.sql` in the Supabase SQL editor **after** 0013.
It creates the purchases tables, permissions and role defaults, approval settings ($100 / $500,
overrun 10% and $25), 10 common FRC vendors, three payment methods, and the private `purchases`
storage bucket. It also moves every open Finances request into Purchases as a submitted request
(the ledger row is kept and linked), so nothing is lost.

From now on each purchase owns exactly one Finances expense: it shows as committed once approved
and as spent once paid or received. Those rows are edited from Purchases, not the Ledger.

## 2. Settings (Purchases > Settings)
- Payment methods: point "Team card" at the bank account in Finances, and pick who holds it.
  Add any other cards. Out-of-pocket buys don't need a method.
- Emergency buy limit: 0 (off) until you set one.
- Who can submit: "Everyone" by default. Switch to "selected only" and turn Submit on for
  individual students under Permissions > People.
- Sub-teams: one per line.

## 3. Permissions (Purchases > Permissions)
Mentors don't approve by default. Turn on Approve small or Approve large for a role, or for one
mentor in the People tab. Finance Lead has Finance sign-off.

## 4. Vendors
Purchases > Vendors: mark the tax-exempt vendors, set the certificate expiry, and upload each
certificate on the vendor's page. Add your usual vendors and their typical ship days.

## 5. Optional
- `PURCHASES_FROM_EMAIL` env var on Vercel (falls back to `RECRUITING_FROM_EMAIL`).
- Each person picks their Purchases email and phone alerts, and their pay-back preference
  (Check, Zelle or Venmo), on the Purchases home page.

## v2: price history
Run `supabase/migrations/0015_purchase_prices.sql` after 0014. It turns on the `pg_trgm` extension
(fuzzy item-name matching) and adds read-only price lookups. Nothing to set up after that:
- Request form: under each item, the last and lowest price paid for that part number (or a similar
  item name). Click a price to use it.
- Request page: each item shows how its price compares with last time, flagged when it's over 15% higher.
- Vendor page: "Items bought here" with last price, range and times bought.
- New Prices tab: look up any part or item, see every time it was bought, a trend line, and a CSV.

Prices count once a request is ordered, received or paid back. Approved-but-not-ordered items show
as quotes. Anyone in Purchases sees prices, vendors and request numbers, never who asked.

## Gifts to the team
Run `supabase/migrations/0056_purchase_gifts.sql` after 0055. On a request, "Who pays?" now also offers
"I paid (or will pay) and it's my gift to the team".
- A gift needs no approval at any amount. For a gifted subscription the form asks who pays next time: if the team
  takes it over, or it renews one the team has, it needs one approval (run `0059_gift_subscriptions.sql`). Someone with Pay out checks the receipt and records it (Pay back tab).
- An approved pay-back that hasn't been paid can be turned into a gift by the person who paid.
- Gifts are never an expense: they don't change cash or budgets. Finances > Gifts has totals per person,
  and the Sankey shows them under In-kind goods.
- At $1,000 in total (all seasons, set in Purchases > Settings) the person is asked on the Purchases home
  page whether to be listed as a sponsor. A Lead publishes the name in Grants & Sponsors > Requests.

## Linking items to Inventory
Run `supabase/migrations/0057_purchase_inventory.sql` after 0056, **before** the code is deployed (the
Purchases pages read its new columns). It doesn't change any stock when it runs.
- Request form: as you type an item or the manufacturer's part number, the matching Inventory part shows under it with a Link button. Linking fills in the empty boxes on that line (item, part number, link and the current Inventory price). Anything typed stays, and the price can be changed.
  It matches the vendor part number, IPN, P-code or a linked barcode, ignoring case and dashes. People
  without Inventory access don't see it; someone who receives or orders can link later.
- An item can also be linked from the purchase page, Receiving, or Inventory > Orders. If it already arrived,
  linking adds the stock then, unless you tick that it was already counted.
- Inventory > Orders has the same Received and "Everything arrived" buttons as Receiving, for people who can receive.
  It goes item by item: what hasn't arrived is under Open and what has is under Received, so an order that came in
  part shows in both. Gifts and paid-back purchases that are being checked in work the same way.
- "Add to Inventory" there turns an item Inventory doesn't have into a part, and adds what already arrived.
- Out-of-pocket purchases and gifts: tick "Check these items in through Receiving" (off by default), or turn it
  on later on the purchase page. Paying back and recording the gift don't wait for it.

## Receipts: kept in Google Drive, read into text
1. Run `npm install` (adds `onnxruntime-web` and `pdfjs-dist`).
2. Run `supabase/migrations/0058_receipt_reading.sql` after 0057, **before** the code is deployed (the
   Purchases pages read its new table). If you ran an earlier copy of this file, run it again.

No API key or outside service: the phone, tablet or computer that adds the receipt does the reading.

- Files go to Google Drive at full size, any kind, up to 5 GB (`0090_purchase_files_in_drive.sql`, see section 5f of
  DOCUMENTATION-SETUP.md). The app shows the text and opens a file only when someone clicks it. Photos keep the
  details the phone saved in them, such as where they were taken.
- An iPhone HEIC photo can't be read when it's added in a browser that can't open it. "Read into text" works on it
  once it's in Drive.
- Receipts and invoices on a purchase are read into text: store, date, items, tax, total. The text
  sits under the file, flags anything that doesn't match, and the buyer can copy the total and date over.
- "Correct it" under a receipt fixes anything that was read wrong, and "Type it in" covers one that can't be
  read. Anyone who may add files to that purchase can do it, and the text then says "Corrected by hand".
- A new request can start from a receipt, which fills in the form. Older receipts have a "Read into text" button.
- Purchases > Table has a search box that also looks through receipt text.
- The reader (about 16 MB) downloads from our own site the first time a device reads a receipt. Closing the
  page before it finishes leaves the receipt unread; "Read into text" picks it up later.
- It reads printed receipts in English. Handwriting and badly crumpled or faded receipts often come out wrong.
- Bambu Lab order pages (screenshots) have their own rules, because they list the items twice and never say "Bambu Lab".
- Code: `lib/receipt-reader/` (two PaddleOCR models, Apache 2.0) and `lib/receipt-parse.ts` (the rules that
  pick out the store, date, items and totals; add stores to `STORES` there).
- Tables with Price, Qty and Total columns fill in the quantity and the price each, as do lines like "2 @ 5.00". Receipts
  read before this was added need "Read again". Free items ($0.00) are added at $0; $0.00 charges such as shipping or fees aren't.
- Invoice number (optional): run `supabase/migrations/0117_invoice_number.sql` after 0116, **before** the code is deployed.
  It's filled in when a receipt or invoice shows one, unless the purchase already has a number. Search finds it too.
- Receipts added in the Finances ledger are kept in Drive the same way, but not read.

## Editing a purchase at any point
Run `supabase/migrations/0113_purchase_edits.sql` after 0062, **before** the code is deployed (the Purchases pages
read its new column).
- The person who made the request, or any Lead, has an Edit request button (Edit order once it's ordered) until it's declined or cancelled.
- Approval is needed again only when the total changes. Before ordering, it goes back to Needs approval. After
  ordering, the order carries on with a "Total changed" flag until someone approves the new total.
- Gifts never need approval, but turning a gift into something the team pays for does.
- Who pays can be switched until it's paid back or the gift is confirmed (undo that first). An order stays on record.
- The kind of purchase and Emergency can't change after approval, the vendor can't after ordering, and items that
  arrived can't be removed.
- History shows who edited it and what changed.

## Several receipts, and items to leave out
No setup. With two or more receipts on a purchase, Files shows what they add up to and whether that matches
the total entered. The buyer can copy the combined total and the latest date over with one click.
- "Correct it or leave items out" has a "Leave out" tick per item, for things on the receipt that aren't part of
  the purchase. The item's price and its share of the tax aren't counted (tax is split by price). Shipping still
  counts in full, unless every item is left out. If the items weren't read, type in just the one to leave out.
- Receipts count, invoices don't, unless there are only invoices.

## Arrival dates
Run `supabase/migrations/0061_arrival_dates.sql` after 0060, **before** the code is deployed (the Purchases and
Inventory pages read its new columns).
- One date for the whole order or purchase, plus a separate date for any item that comes on a different day.
  Set them on the purchase page or in Receiving. "Record the order" still has its Expected date.
- Whoever orders or receives can set them. For out-of-pocket purchases and gifts, so can the buyer.
- Receiving is grouped by Late, Today, Next 7 days, Later and No date yet. Inventory shows the same dates.

## Confirming gifts, and the history
- "Your gifts to the team" on the Purchases home page stays hidden until someone reaches 90% of the sponsor amount
  in Settings ($900 of $1,000), so giving isn't a contest.
Run `supabase/migrations/0062_pay_back_badge.sql` after 0061.
- A Lead with Pay out can confirm their own gift. Everyone else's gift needs a second person. Paying someone back
  always needs a second person.
- The purchase's History lists who confirmed or undid a gift (and that it was their own), who added or removed
  files, who changed the receipt total, and who corrected a receipt or left items out of it. Nobody can edit it.
- The Pay back badge only counts what you can act on yourself.

## Gifting part of a purchase
Run `supabase/migrations/0115_gift_part.sql` after 0114, **before** the code is deployed.
- "Gift some of these items" under the items moves what's ticked (or some of a quantity) to its own purchase, marked as
  a gift. Shipping, tax and a receipt total already entered are split by item cost. What's left keeps its approval.
- For the person who made the request, and Leads. Not for subscriptions, orders the team already paid for, or
  purchases already paid back.
- Both parts use one receipt. Until the gift is confirmed, "Put these items back" undoes it.

## Request numbers
Run `supabase/migrations/0122_reuse_request_numbers.sql` after 0121 (before or after deploying). A cancelled request gives up its
number: the next new request takes the lowest number not in use. That also goes for deleted drafts and skipped numbers. The
cancelled one still shows the number it had.

## Package tracking
Run `supabase/migrations/0116_package_tracking.sql` after 0115, **before** the code is deployed. Old tracking links are kept.
Paste tracking numbers or links when recording an order, or under Tracking on the purchase page. Each one shows as a
link to the carrier's page, with a button to copy the number. A number from an unknown carrier has the copy button only.

**Automatic arrival dates are built but switched off** (2026-12-29). Nothing contacts a carrier. To turn them on, set
`AUTO_TRACKING` to `true` in `lib/tracking-carriers.ts` and add keys: UPS, FedEx and DHL then update the arrival date
about every 4 hours, on the website's background schedule, and once when a number is added. Each needs a free sign-up,
its keys in Vercel (Production and Preview), and a redeploy. Purchases > Settings then shows which are on.

| Carrier | Sign up at | Vercel variables |
| --- | --- | --- |
| UPS | developer.ups.com: add an app with the Tracking and Authorization (OAuth) products. It may ask for a UPS account number. | `UPS_CLIENT_ID`, `UPS_CLIENT_SECRET` |
| FedEx | developer.fedex.com: make an organization, then a project with the Track API (Basic Integrated Visibility). Use the production keys. | `FEDEX_API_KEY`, `FEDEX_SECRET_KEY` |
| DHL | developer.dhl.com: add an app with Shipment Tracking - Unified. 250 checks a day. | `DHL_API_KEY` |

- USPS limits its free service to whoever shipped the package, and Amazon has none, so those only get a link.
- With several packages, the arrival date is the last one's. A date typed by hand stays until the carrier changes its own.
- "Delivered" doesn't check anything in. Someone still does that in Receiving.

## Not built yet
Card statement matching, grant spending reports, low-stock reorder.
