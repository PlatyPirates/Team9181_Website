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

## Not in v1
Card statement matching, low-stock reorder, and vendor price history.
