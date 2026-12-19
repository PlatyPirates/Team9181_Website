-- Team Events: prep docs (SirFelix 2026-12-19).
-- Needs 0050_team_events.sql. Safe to run twice.
--
-- Each event can have prep docs: brainstorm, research, timeline, budget, a
-- media folder, or any other Drive file or link. They live in a "Prep" folder
-- inside the event's Drive folder and stay with the event, so whoever runs the
-- same event next year can find them (and copy them).
--
-- Who can see a doc:
--   team     everyone who can see the event
--   going    people signed up (going) and their parents
--   select   people the organizer picks (evt_doc_people)
--   mentors  mentors (+ parents when include_parents)
--   leads    Leads only
-- Organizers of the event and anyone with edit_any always see every doc.
-- The app also shares each Drive file with exactly those people (by email),
-- so the Drive file is as private as the portal says. shared_with tracks the
-- emails the app added, so it only ever removes its own grants.

create table if not exists public.evt_docs (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.evt_events(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  kind text not null default 'file' check (kind in ('doc','sheet','slides','folder','file','link')),
  template text,
  drive_file_id text,
  url text not null check (url ~ '^https://'),
  about text check (about is null or length(about) <= 500),
  audience text not null default 'team' check (audience in ('team','going','select','mentors','leads')),
  include_parents boolean not null default false,
  others_edit boolean not null default false,   -- people who can see it can also edit (else view only)
  copied_from uuid references public.evt_docs(id) on delete set null,
  sort int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  shared_with jsonb not null default '{}'::jsonb,  -- email -> {"p": permission id, "r": role}, grants the app made
  share_errors jsonb not null default '[]'::jsonb, -- [{"name":..,"email":..,"error":..}] from the last sync
  synced_at timestamptz,
  needs_sync boolean not null default true
);
create index if not exists evt_docs_event on public.evt_docs (event_id);
create index if not exists evt_docs_sync on public.evt_docs (needs_sync) where needs_sync and drive_file_id is not null;

create table if not exists public.evt_doc_people (
  doc_id uuid not null references public.evt_docs(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  primary key (doc_id, member_id)
);

-- Who can see one doc.
create or replace function public.evt_doc_visible(d uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when public.evt_manages(x.event_id, uid) then true
      when not public.evt_visible(x.event_id, uid) then false
      when x.audience = 'team' then true
      when x.audience = 'going' then exists (
        select 1 from public.evt_signups s where s.event_id = x.event_id and s.status = 'going'
           and (s.member_id = uid or public.evt_is_parent_of(s.member_id, uid)))
      when x.audience = 'select' then exists (select 1 from public.evt_doc_people p where p.doc_id = x.id and p.member_id = uid)
      when x.audience = 'mentors' then exists (
        select 1 from public.profiles p where p.id = uid and p.status = 'active'
           and (p.role in ('mentor','lead') or (x.include_parents and p.role = 'parent')))
      when x.audience = 'leads' then exists (select 1 from public.profiles p where p.id = uid and p.status = 'active' and p.role = 'lead')
      else false
    end
    from public.evt_docs x where x.id = d
  ), false);
$$;

-- The people a doc should be shared with in Drive: id, email, and whether they edit.
-- Service role only (used by the sync job).
create or replace function public.evt_doc_audience(d uuid)
returns table (member_id uuid, email text, google_email text, can_edit boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, g.google_email,
         public.evt_manages(x.event_id, p.id) or x.others_edit
    from public.evt_docs x
    join public.profiles p on p.status = 'active'
    left join public.google_calendar_links g on g.user_id = p.id
   where x.id = d and public.evt_doc_visible(x.id, p.id);
$$;
revoke all on function public.evt_doc_audience(uuid) from public, anon, authenticated;
grant execute on function public.evt_doc_audience(uuid) to service_role;

-- Anything that changes who can see docs marks them for the next sync.
create or replace function public.evt_docs_touch() returns trigger
language plpgsql security definer set search_path = public as $$
declare e uuid;
begin
  e := coalesce(new.event_id, old.event_id);
  update public.evt_docs set needs_sync = true where event_id = e and not needs_sync;
  return null;
end $$;

drop trigger if exists evt_docs_touch_signups on public.evt_signups;
create trigger evt_docs_touch_signups after insert or delete or update of status, member_id on public.evt_signups
  for each row execute function public.evt_docs_touch();
drop trigger if exists evt_docs_touch_orgs on public.evt_organizers;
create trigger evt_docs_touch_orgs after insert or delete on public.evt_organizers
  for each row execute function public.evt_docs_touch();

create or replace function public.evt_doc_people_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.evt_docs set needs_sync = true where id = coalesce(new.doc_id, old.doc_id);
  return null;
end $$;
drop trigger if exists evt_doc_people_touch on public.evt_doc_people;
create trigger evt_doc_people_touch after insert or delete on public.evt_doc_people
  for each row execute function public.evt_doc_people_touch();

-- Past prep docs for the "reuse from past events" library: docs the person can
-- see from other events, newest first. Same type first, then a title match.
create or replace function public.evt_prep_library(p_event uuid, p_search text default null)
returns table (id uuid, event_id uuid, event_title text, event_starts timestamptz, type_key text,
               name text, kind text, url text, drive_file_id text, about text, same_type boolean)
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid() uid), cur as (select type_key, title from public.evt_events where id = p_event)
  select d.id, e.id, e.title, e.starts_at, e.type_key, d.name, d.kind, d.url, d.drive_file_id, d.about,
         e.type_key = (select type_key from cur)
    from public.evt_docs d
    join public.evt_events e on e.id = d.event_id
   where d.event_id <> p_event
     and public.evt_doc_visible(d.id, (select uid from me))
     and (coalesce(trim(p_search), '') = ''
          or e.title ilike '%' || trim(p_search) || '%' or d.name ilike '%' || trim(p_search) || '%')
   order by (e.type_key = (select type_key from cur)) desc, e.starts_at desc, d.sort
   limit 200;
$$;
grant execute on function public.evt_prep_library(uuid, text) to authenticated;
grant execute on function public.evt_doc_visible(uuid, uuid) to authenticated;

alter table public.evt_docs enable row level security;
alter table public.evt_doc_people enable row level security;
drop policy if exists "read docs" on public.evt_docs;
create policy "read docs" on public.evt_docs for select using (public.evt_doc_visible(id));
drop policy if exists "read doc people" on public.evt_doc_people;
create policy "read doc people" on public.evt_doc_people for select
  using (exists (select 1 from public.evt_docs d where d.id = doc_id and public.evt_manages(d.event_id)));
-- Writes go through the server (service role) after an evt_manages check.
grant select (id, event_id, name, kind, template, drive_file_id, url, about, audience, include_parents, others_edit,
              copied_from, sort, created_by, created_at, updated_at, share_errors, synced_at, needs_sync)
  on public.evt_docs to authenticated;
grant select on public.evt_doc_people to authenticated;
