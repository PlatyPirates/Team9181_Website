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
