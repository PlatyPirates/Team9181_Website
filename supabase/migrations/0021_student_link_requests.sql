-- 0021: students can ask to be linked to a parent who already has a portal account.
-- Until now only parents could file a link request (parent_id set, student_name typed).
-- A student request is the other way round: student_id set, parent_name (and maybe
-- parent_email) typed, and the approving Lead picks the parent account.
-- Safe to run more than once.

alter table public.guardian_link_requests alter column parent_id drop not null;
alter table public.guardian_link_requests alter column student_name drop not null;
alter table public.guardian_link_requests add column if not exists parent_name text;
alter table public.guardian_link_requests add column if not exists parent_email text;
alter table public.guardian_link_requests
  add column if not exists requested_by uuid references public.profiles(id) on delete cascade default auth.uid();
update public.guardian_link_requests set requested_by = parent_id where requested_by is null;

alter table public.guardian_link_requests drop constraint if exists guardian_link_requests_one_side;
alter table public.guardian_link_requests add constraint guardian_link_requests_one_side check (
  (parent_id is not null and student_name is not null)
  or (student_id is not null and parent_name is not null)
);

-- Read: the parent, the student who asked, or a Lead.
drop policy if exists "read" on public.guardian_link_requests;
create policy "read" on public.guardian_link_requests for select
  using (parent_id = auth.uid() or requested_by = auth.uid() or public.is_lead());

-- A student files a request for themselves.
drop policy if exists "student files own" on public.guardian_link_requests;
create policy "student files own" on public.guardian_link_requests for insert
  with check (
    requested_by = auth.uid()
    and student_id = auth.uid()
    and parent_id is null
    and parent_name is not null
    and status = 'pending'
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'student')
  );

-- Withdraw: whoever asked, while it's still pending, or a Lead.
drop policy if exists "withdraw own" on public.guardian_link_requests;
create policy "withdraw own" on public.guardian_link_requests for delete
  using (
    ((parent_id = auth.uid() or requested_by = auth.uid()) and status = 'pending')
    or public.is_lead()
  );
