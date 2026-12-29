# Finances app: setup (v1)

All files are written into your local repo, uncommitted. `tsc`, `eslint` and `next build` pass.

## 1. Database
Run `supabase/migrations/0012_finance.sql` in the Supabase SQL editor **after** 0011_funding.sql.
It creates the finance tables, permissions, the starter category tree, the private `finance`
storage bucket (receipts), and a restricted fund for every awarded grant that has spending rules.

## 2. People
- Create the Finance Lead account and give them the Finance Lead role. That role gets every
  finance permission except "manage permissions" by default (Team Admin has all).
- Finances > Settings > General: pick the treasurer.
- Students see the high-level Sankey only; mentors/leads see detail. Change anything in Finances > Permissions.

## 3. The bank account
Finances > Settings > Accounts: add the 501(c)(3) checking account with its opening balance and the
date of that balance (start of the oldest season you will load).

## 4. History
Finances > Import, one season at a time, oldest first:
- **Bank statements** (CSV export from the bank): map Date / Description / Amount, pick the account.
  Deposits that match a sponsor or grant name are unticked automatically, since Grants & Sponsors already counts them.
- **Spreadsheets** of expenses or income: same wizard, choose Expenses or Income.
- **Old budgets**: choose Budget, columns Category + Amount (+ Season).
- Every import can be undone in one click from the list under the wizard.
- Receipts: open an expense in the Ledger and attach the photo/PDF.

## 5. A season budget
Finances > Budget > pick the season > "Copy last season" or "Start from actuals", adjust each
category, Save. Income targets go on the Money in side; spending caps on the Money out side.

## 6. Categories
Finances > Settings > Categories: add, rename, recolor, nest (up to 3 levels, e.g. Robot > Mechanical > Drivetrain),
or archive. Anything with sub-categories becomes expandable in the Sankey.

## 7. Subscriptions & Renewals (migration 0039)
Run `supabase/migrations/0039_subscriptions.sql` in the Supabase SQL editor **after** 0038_inventory.sql,
before deploying the code (the Purchases form reads the new columns).

- **Finances > Subscriptions** lists every recurring cost: monthly/yearly subscriptions (e.g. Claude) and
  renewals (website domain, licenses, memberships), with per-month / per-year totals and what renews in the next 30 days.
- **Existing ones**: "+ Add an existing one" (needs the new *Subscriptions* permission: Lead, Finance Lead,
  Business Mentor and Team Admin by default; change it in Finances > Permissions).
- **New ones** go through Purchases: on the request form pick *Subscription* or *Needs renewing* and the
  extra fields open (billing cycle, next date, auto-renew, owner, reminder, account, manage link). When the
  request is approved it shows up here automatically. "Is this renewing one we already have?" updates the existing one instead.
- **Price changed in Purchases** (run `0114_subscription_price_ask.sql` after 0113, before the code is deployed): when
  the purchase behind a subscription is edited and its new total is approved, the subscription is flagged here with
  "Update to $X" and "Keep $Y". Nothing changes until someone picks one, and the history shows who did.
- **Renewing**: open a subscription and *Mark renewed* (optionally records the payment in the Ledger), or
  *Request the renewal in Purchases* to send it through approval. Auto-renewing ones roll their date forward by themselves.
- **Reminders**: once a day (8 AM Central, part of the background schedule) the owner and everyone with the
  Subscriptions permission get one email + ntfy push listing what's inside its reminder window, and a second one on
  the day a non-auto-renewing one expires. Each person can turn them off under Finances > Subscriptions > My alerts.
  Optional env var `FINANCES_FROM_EMAIL` (falls back to PURCHASES_FROM_EMAIL / RECRUITING_FROM_EMAIL).
- Never store passwords: the *Account / login* field is only for which account it's under.
