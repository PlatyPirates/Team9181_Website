-- 0022: everyone can change their username from Profile. Mentors, Leads and
-- parents change it straight away; a student's change waits for a linked parent
-- or a Lead to approve it. The change itself is written by the server with the
-- service role (profiles_guard_self_edit still blocks members from editing
-- username directly). Safe to run more than once.

create table if not exists public.username_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  new_username text not null,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
-- One waiting request per member.
create unique index if not exists username_requests_one_pending
  on public.username_requests (user_id) where status = 'pending';

alter table public.username_requests enable row level security;

drop policy if exists "read" on public.username_requests;
create policy "read" on public.username_requests for select
  using (user_id = auth.uid() or public.is_guardian_of(user_id) or public.is_lead());

drop policy if exists "file own" on public.username_requests;
create policy "file own" on public.username_requests for insert
  with check (user_id = auth.uid() and status = 'pending' and decided_by is null);

drop policy if exists "withdraw own" on public.username_requests;
create policy "withdraw own" on public.username_requests for delete
  using (user_id = auth.uid() and status = 'pending');
-- Approve / decline go through the server (service role) after it checks the
-- decider is a Lead or a linked parent.
