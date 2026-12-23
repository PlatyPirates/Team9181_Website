-- 0055: Fix "new row violates row-level security policy for table pur_requests"
-- when someone saves or submits a new purchase request.
--
-- The app inserts the request and reads its id back in the same statement, so
-- Postgres also checks the read policy on the new row. That policy only called
-- pur_can_see(id), which looks the request up in the table, and a row can't be
-- found there until the statement that adds it has finished. Checking the
-- requester on the row itself needs no lookup. Who can see what is unchanged.
--
-- Run after 0014_purchases.sql. Safe to run more than once.

drop policy if exists "read requests" on public.pur_requests;
create policy "read requests" on public.pur_requests for select
  using (requested_by = auth.uid() or public.pur_can_see(id));
