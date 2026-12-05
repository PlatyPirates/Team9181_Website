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

## Not built yet
Card statement matching, grant spending reports, low-stock reorder.
