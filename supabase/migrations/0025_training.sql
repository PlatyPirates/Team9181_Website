-- Training app v1 (portal /portal/training).
-- Run after 0024_app_access.sql.
--
-- Mentors and Leads write training modules in the portal's block editor; students
-- work through them. A module is a list of sections, each a list of blocks, stored as
-- JSON. Authors edit a private draft (trn_module_drafts); Publish snapshots the draft
-- into trn_module_versions and copies its title/areas/etc. onto trn_modules, which is
-- what learners see. Progress is one row per learner and module.
--
-- Every write goes through a security definer function below (trn_create_module,
-- trn_save_draft, trn_lock, trn_publish, trn_request_review, trn_set_status,
-- trn_restore_version, trn_delete_module, trn_view_section, trn_heartbeat), so the
-- rules live in one place.

do $$
begin
  if to_regprocedure('public.funding_role_key(public.profiles)') is null then
    raise exception 'Run 0011_funding.sql first: Training uses funding_role_key().';
  end if;
  if to_regprocedure('public.is_team_admin(uuid)') is null then
    raise exception 'Run 0009_team_admin_alumni.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as Finances and Purchases)
-- ============================================================
create table if not exists public.trn_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.trn_perms (key, label, description, grp, sort) values
  ('take',        'Take training',   'Work through published modules and keep their own progress', 'seeing', 10),
  ('progress',    'See progress',    'See progress of learners on modules in their areas, and of people in their subteams', 'seeing', 20),
  ('author',      'Write modules',   'Create modules and edit drafts in their areas (without Publish, drafts go to review)', 'working', 30),
  ('publish',     'Publish',         'Publish, unpublish and archive modules in their areas, and review drafts sent to them', 'working', 40),
  ('all_areas',   'All areas',       'Write, publish and see progress in every area, not only their own', 'working', 50),
  ('manage_areas','Areas',           'Give people extra areas to write in', 'running', 60),
  ('settings',    'Settings',        'Upload size limit and other Training settings', 'running', 70),
  ('manage_permissions', 'Permissions', 'Edit this permission grid and per-person overrides', 'running', 80)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.trn_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.trn_perms(key) on delete cascade,
  primary key (role_key, perm)
);

-- Leads: everything. Finance Lead: same as a mentor with an area (Business).
-- Captains / Sub-Team Leads: write drafts for review, see their subteam's progress.
insert into public.trn_role_defaults (role_key, perm)
select r, p from (values
  ('student','take'),
  ('student_leader','take'), ('student_leader','progress'), ('student_leader','author'),
  ('mentor','take'), ('mentor','progress'), ('mentor','author'), ('mentor','publish'),
  ('mentor_business','take'), ('mentor_business','progress'), ('mentor_business','author'), ('mentor_business','publish'),
  ('lead_finance','take'), ('lead_finance','progress'), ('lead_finance','author'), ('lead_finance','publish')
) as v(r, p)
on conflict do nothing;

insert into public.trn_role_defaults (role_key, perm)
select r.k, pp.key from (values ('lead'), ('team_admin')) as r(k)
cross join public.trn_perms pp
on conflict do nothing;

create table if not exists public.trn_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.trn_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.trn_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.trn_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        exists (select 1 from public.trn_role_defaults d
                 where d.role_key = public.funding_role_key(p) and d.perm = want))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

create or replace function public.trn_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(pp.key order by pp.sort), '{}')
  from public.trn_perms pp
  where public.trn_can(pp.key, uid);
$$;

-- ============================================================
-- 2. Areas
--   A module carries one or more areas (programming, mechanical, build, business,
--   media, drive_team, general, safety; new mentor areas in lib/roles.ts just work).
--   A member's own areas: their mentor_title (mentors), business (Finance Lead),
--   their subteams lower-cased (Captains / Sub-Team Leads), plus any extra areas a
--   Lead gave them in Training > Areas.
-- ============================================================
create table if not exists public.trn_member_areas (
  user_id uuid not null references public.profiles(id) on delete cascade,
  area text not null check (area ~ '^[a-z_]{2,40}$'),
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, area)
);

create or replace function public.trn_areas_of(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct a) filter (where a is not null), '{}'::text[]) from (
    select case when p.role = 'mentor' then p.mentor_title end as a from public.profiles p where p.id = uid
    union all
    select 'business' from public.profiles p where p.id = uid and p.role = 'lead' and p.lead_title = 'finance'
    union all
    select lower(replace(trim(s), ' ', '_')) from public.profiles p, unnest(coalesce(p.subteams, '{}'::text[])) s
     where p.id = uid and p.role = 'student' and p.student_title in ('team_captain','subteam_lead')
    union all
    select area from public.trn_member_areas where user_id = uid
  ) x;
$$;

-- Does the signed-in member cover any of these areas?
create or replace function public.trn_area_ok(areas text[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.trn_can('all_areas') or coalesce(areas && public.trn_areas_of(auth.uid()), false);
$$;

-- ============================================================
-- 3. Settings
-- ============================================================
create table if not exists public.trn_settings (
  id boolean primary key default true check (id),
  upload_mb int not null default 25 check (upload_mb between 1 and 50),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.trn_settings (id) values (true) on conflict do nothing;

-- ============================================================
-- 4. Modules, drafts, versions
-- ============================================================
create table if not exists public.trn_modules (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- What learners see (copied from the draft on publish; kept in step with the
  -- draft until the first publish).
  title text not null,
  summary text,
  cover jsonb,
  areas text[] not null default array['general'],
  level text not null default 'intro' check (level in ('intro','intermediate','advanced')),
  est_minutes int check (est_minutes is null or est_minutes between 1 and 600),
  tags text[] not null default '{}',
  prereqs uuid[] not null default '{}',
  prereq_mode text not null default 'soft' check (prereq_mode in ('soft','hard')),
  completion text not null default 'viewed' check (completion in ('viewed')),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  published_version_id uuid,
  published_at timestamptz,
  published_by uuid references public.profiles(id) on delete set null,
  review_requested_by uuid references public.profiles(id) on delete set null,
  review_requested_at timestamptz,
  review_note text,
  owner_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists trn_modules_status on public.trn_modules (status);

create table if not exists public.trn_module_drafts (
  module_id uuid primary key references public.trn_modules(id) on delete cascade,
  draft jsonb not null,
  -- true when the draft has changes that aren't published yet
  dirty boolean not null default true,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  locked_by uuid references public.profiles(id) on delete set null,
  locked_at timestamptz
);

create table if not exists public.trn_module_versions (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  version int not null,
  meta jsonb not null,
  content jsonb not null,
  note text,
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now(),
  unique (module_id, version)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'trn_modules_published_version_fk') then
    alter table public.trn_modules add constraint trn_modules_published_version_fk
      foreign key (published_version_id) references public.trn_module_versions(id) on delete set null;
  end if;
end $$;

-- ============================================================
-- 5. Progress
-- ============================================================
create table if not exists public.trn_progress (
  member_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  version_id uuid references public.trn_module_versions(id) on delete set null,
  status text not null default 'in_progress' check (status in ('in_progress','completed')),
  last_section text,
  sections_viewed text[] not null default '{}',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  seconds_spent int not null default 0,
  last_seen_at timestamptz not null default now(),
  primary key (member_id, module_id)
);
create index if not exists trn_progress_module on public.trn_progress (module_id);

-- ============================================================
-- 6. Access helpers
-- ============================================================
create or replace function public.trn_can_edit(mod uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select mod is not null and public.trn_can('author') and exists (
    select 1 from public.trn_modules m
     where m.id = mod and (public.trn_area_ok(m.areas) or m.owner_id = auth.uid()));
$$;

create or replace function public.trn_can_publish(mod uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select mod is not null and public.trn_can('publish') and exists (
    select 1 from public.trn_modules m where m.id = mod and public.trn_area_ok(m.areas));
$$;

-- Learner progress: self, a parent of the learner, or someone with See progress for
-- the module's area or the learner's subteam.
create or replace function public.trn_can_see_progress(learner uuid, mod uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select learner = auth.uid()
      or public.is_guardian_of(learner)
      or (public.trn_can('progress') and (
            public.trn_can('all_areas')
            or exists (select 1 from public.trn_modules m where m.id = mod and m.areas && public.trn_areas_of(auth.uid()))
            or exists (select 1 from public.profiles me, public.profiles l
                        where me.id = auth.uid() and l.id = learner
                          and coalesce(me.subteams, '{}') && coalesce(l.subteams, '{}'))));
$$;

-- ============================================================
-- 7. Authoring functions
-- ============================================================
create or replace function public.trn_slugify(t text)
returns text language sql immutable as $$
  select coalesce(nullif(left(trim(both '-' from regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]+', '-', 'g')), 60), ''), 'module');
$$;

create or replace function public.trn_create_module(p_title text, p_areas text[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  base text := public.trn_slugify(p_title);
  s text := base;
  n int := 1;
  new_id uuid;
  areas text[] := coalesce(p_areas, '{}');
begin
  if not public.trn_can('author') then raise exception 'You don''t have permission to write modules.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give the module a title.'; end if;
  if cardinality(areas) = 0 then raise exception 'Pick at least one area.'; end if;
  if not public.trn_area_ok(areas) then raise exception 'You can only write modules in your own areas.'; end if;
  while exists (select 1 from public.trn_modules where slug = s) loop
    n := n + 1; s := left(base, 55) || '-' || n;
  end loop;
  insert into public.trn_modules (slug, title, areas, owner_id, created_by)
  values (s, left(trim(p_title), 140), areas, auth.uid(), auth.uid())
  returning id into new_id;
  insert into public.trn_module_drafts (module_id, draft, updated_by, locked_by, locked_at)
  values (new_id, jsonb_build_object(
    'meta', jsonb_build_object('title', left(trim(p_title), 140), 'summary', '', 'areas', to_jsonb(areas), 'level', 'intro',
                               'est_minutes', null, 'tags', '[]'::jsonb, 'prereqs', '[]'::jsonb, 'prereq_mode', 'soft', 'cover', null),
    'sections', jsonb_build_array(jsonb_build_object('id', 's' || substr(md5(random()::text), 1, 8), 'title', 'Introduction', 'blocks', '[]'::jsonb))
  ), auth.uid(), auth.uid(), now());
  return new_id;
end $$;

-- Copy draft meta onto the module row (what learners and the catalog read).
create or replace function public.trn_apply_meta(mod uuid, meta jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.trn_modules set
    title = coalesce(nullif(left(trim(meta->>'title'), 140), ''), title),
    summary = nullif(left(coalesce(meta->>'summary', ''), 600), ''),
    cover = case when jsonb_typeof(meta->'cover') = 'object' then meta->'cover' else null end,
    areas = coalesce((select array_agg(x) from jsonb_array_elements_text(case when jsonb_typeof(meta->'areas') = 'array' then meta->'areas' else '[]' end) x
                       where x ~ '^[a-z_]{2,40}$'), areas),
    level = case when meta->>'level' in ('intro','intermediate','advanced') then meta->>'level' else level end,
    est_minutes = case when (meta->>'est_minutes') ~ '^\d{1,3}$' and (meta->>'est_minutes')::int between 1 and 600
                       then (meta->>'est_minutes')::int else null end,
    tags = coalesce((select array_agg(left(x, 40)) from jsonb_array_elements_text(case when jsonb_typeof(meta->'tags') = 'array' then meta->'tags' else '[]' end) x), '{}'),
    prereqs = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(case when jsonb_typeof(meta->'prereqs') = 'array' then meta->'prereqs' else '[]' end) x
                         where x ~ '^[0-9a-f-]{36}$' and x::uuid <> mod and exists (select 1 from public.trn_modules o where o.id = x::uuid)), '{}'),
    prereq_mode = case when meta->>'prereq_mode' = 'hard' then 'hard' else 'soft' end
  where id = mod;
end $$;

-- Take (or check) the edit lock. A lock goes stale after 2 minutes without a save.
-- Returns null when the caller holds the lock, else the holder's name.
create or replace function public.trn_lock(mod uuid, force boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare d public.trn_module_drafts;
begin
  if not public.trn_can_edit(mod) then raise exception 'You can''t edit this module.'; end if;
  select * into d from public.trn_module_drafts where module_id = mod for update;
  if d.locked_by is not null and d.locked_by <> auth.uid() and d.locked_at > now() - interval '2 minutes' and not force then
    return (select coalesce(nullif(full_name, ''), username) from public.profiles where id = d.locked_by);
  end if;
  update public.trn_module_drafts set locked_by = auth.uid(), locked_at = now() where module_id = mod;
  return null;
end $$;

create or replace function public.trn_save_draft(mod uuid, p_draft jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  holder text;
  st text;
begin
  if jsonb_typeof(p_draft) <> 'object' or jsonb_typeof(p_draft->'sections') <> 'array' or jsonb_typeof(p_draft->'meta') <> 'object' then
    raise exception 'That draft is not in the right shape.';
  end if;
  if octet_length(p_draft::text) > 1500000 then raise exception 'This module is too big to save. Split it into two modules.'; end if;
  holder := public.trn_lock(mod, false);
  if holder is not null then return holder; end if;
  update public.trn_module_drafts
     set draft = p_draft, dirty = true, updated_by = auth.uid(), updated_at = now(), locked_at = now()
   where module_id = mod;
  select status into st from public.trn_modules where id = mod;
  if st = 'draft' then perform public.trn_apply_meta(mod, p_draft->'meta'); end if;
  return null;
end $$;

create or replace function public.trn_publish(mod uuid, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  d public.trn_module_drafts;
  v int;
  vid uuid;
  new_areas text[];
begin
  if not public.trn_can_publish(mod) then raise exception 'You can''t publish this module.'; end if;
  select * into d from public.trn_module_drafts where module_id = mod for update;
  if d.draft is null then raise exception 'Nothing to publish.'; end if;
  if jsonb_array_length(d.draft->'sections') = 0 then raise exception 'Add at least one section first.'; end if;
  select array_agg(x) into new_areas from jsonb_array_elements_text(coalesce(d.draft->'meta'->'areas', '[]')) x;
  if coalesce(cardinality(new_areas), 0) = 0 then raise exception 'Pick at least one area.'; end if;
  if not public.trn_area_ok(new_areas) then raise exception 'You can only publish modules in your own areas.'; end if;
  select coalesce(max(version), 0) + 1 into v from public.trn_module_versions where module_id = mod;
  insert into public.trn_module_versions (module_id, version, meta, content, note, published_by)
  values (mod, v, d.draft->'meta', jsonb_build_object('sections', d.draft->'sections'), nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid())
  returning id into vid;
  perform public.trn_apply_meta(mod, d.draft->'meta');
  update public.trn_modules set status = 'published', published_version_id = vid, published_at = now(), published_by = auth.uid(),
    review_requested_by = null, review_requested_at = null, review_note = null
   where id = mod;
  update public.trn_module_drafts set dirty = false where module_id = mod;
  return v;
end $$;

-- Writers without Publish send their draft to a mentor or Lead in the area.
create or replace function public.trn_request_review(mod uuid, p_note text default null, cancel boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.trn_can_edit(mod) then raise exception 'You can''t edit this module.'; end if;
  update public.trn_modules set
    review_requested_by = case when cancel then null else auth.uid() end,
    review_requested_at = case when cancel then null else now() end,
    review_note = case when cancel then null else nullif(left(trim(coalesce(p_note, '')), 500), '') end
  where id = mod;
end $$;

-- Unpublish (back to draft, hidden from learners), archive, or bring back.
create or replace function public.trn_set_status(mod uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.trn_modules;
begin
  if not public.trn_can_publish(mod) then raise exception 'You can''t change this module.'; end if;
  select * into m from public.trn_modules where id = mod;
  if p_status = 'published' then
    if m.published_version_id is null then raise exception 'Publish it first.'; end if;
    update public.trn_modules set status = 'published' where id = mod;
  elsif p_status in ('draft','archived') then
    update public.trn_modules set status = p_status where id = mod;
  else
    raise exception 'Unknown status.';
  end if;
end $$;

create or replace function public.trn_restore_version(p_version uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.trn_module_versions;
begin
  select * into v from public.trn_module_versions where id = p_version;
  if v.id is null or not public.trn_can_edit(v.module_id) then raise exception 'You can''t edit this module.'; end if;
  if public.trn_lock(v.module_id, false) is not null then raise exception 'Someone else is editing this module right now.'; end if;
  update public.trn_module_drafts
     set draft = jsonb_build_object('meta', v.meta, 'sections', v.content->'sections'),
         dirty = true, updated_by = auth.uid(), updated_at = now()
   where module_id = v.module_id;
end $$;

-- Delete outright: only a module nobody has taken (others get archived).
create or replace function public.trn_delete_module(mod uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.trn_can_publish(mod) or (public.trn_can_edit(mod) and
          exists (select 1 from public.trn_modules where id = mod and published_version_id is null))) then
    raise exception 'You can''t delete this module.';
  end if;
  if exists (select 1 from public.trn_progress where module_id = mod) then
    raise exception 'People have started this module. Archive it instead.';
  end if;
  delete from public.trn_modules where id = mod;
end $$;

-- ============================================================
-- 8. Learning functions
-- ============================================================
create or replace function public.trn_view_section(mod uuid, p_section text)
returns text language plpgsql security definer set search_path = public as $$
declare
  m public.trn_modules;
  ids text[];
  p public.trn_progress;
  viewed text[];
  done boolean;
begin
  if not public.trn_can('take') then return null; end if;
  select * into m from public.trn_modules where id = mod and status = 'published';
  if m.id is null then return null; end if;
  select array_agg(s->>'id') into ids
    from public.trn_module_versions v, jsonb_array_elements(v.content->'sections') s
   where v.id = m.published_version_id;
  if p_section is null or not (p_section = any(coalesce(ids, '{}'))) then return null; end if;

  insert into public.trn_progress (member_id, module_id, version_id, last_section, sections_viewed)
  values (auth.uid(), mod, m.published_version_id, p_section, array[p_section])
  on conflict (member_id, module_id) do update set
    version_id = excluded.version_id,
    last_section = excluded.last_section,
    sections_viewed = case when p_section = any(trn_progress.sections_viewed) then trn_progress.sections_viewed
                           else trn_progress.sections_viewed || p_section end,
    last_seen_at = now()
  returning * into p;

  viewed := p.sections_viewed;
  done := not exists (select 1 from unnest(ids) i where not (i = any(viewed)));
  if done and p.status <> 'completed' then
    update public.trn_progress set status = 'completed', completed_at = now()
     where member_id = auth.uid() and module_id = mod;
    return 'completed';
  end if;
  return p.status;
end $$;

-- Time on task: the player reports active seconds every 30s (capped per call).
create or replace function public.trn_heartbeat(mod uuid, p_seconds int)
returns void language sql security definer set search_path = public as $$
  update public.trn_progress
     set seconds_spent = seconds_spent + greatest(0, least(coalesce(p_seconds, 0), 90)), last_seen_at = now()
   where member_id = auth.uid() and module_id = mod and public.trn_can('take');
$$;

-- ============================================================
-- 9. Row Level Security
-- ============================================================
alter table public.trn_perms enable row level security;
alter table public.trn_role_defaults enable row level security;
alter table public.trn_perm_overrides enable row level security;
alter table public.trn_member_areas enable row level security;
alter table public.trn_settings enable row level security;
alter table public.trn_modules enable row level security;
alter table public.trn_module_drafts enable row level security;
alter table public.trn_module_versions enable row level security;
alter table public.trn_progress enable row level security;

drop policy if exists "read perms" on public.trn_perms;
create policy "read perms" on public.trn_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.trn_role_defaults;
create policy "read role defaults" on public.trn_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.trn_role_defaults;
create policy "edit role defaults" on public.trn_role_defaults for all
  using (public.trn_can('manage_permissions')) with check (public.trn_can('manage_permissions'));
drop policy if exists "read overrides" on public.trn_perm_overrides;
create policy "read overrides" on public.trn_perm_overrides for select
  using (user_id = auth.uid() or public.trn_can('manage_permissions'));
drop policy if exists "edit overrides" on public.trn_perm_overrides;
create policy "edit overrides" on public.trn_perm_overrides for all
  using (public.trn_can('manage_permissions')) with check (public.trn_can('manage_permissions'));

drop policy if exists "read areas" on public.trn_member_areas;
create policy "read areas" on public.trn_member_areas for select using (public.is_active_member());
drop policy if exists "edit areas" on public.trn_member_areas;
create policy "edit areas" on public.trn_member_areas for all
  using (public.trn_can('manage_areas')) with check (public.trn_can('manage_areas'));

drop policy if exists "read settings" on public.trn_settings;
create policy "read settings" on public.trn_settings for select using (public.is_active_member());
drop policy if exists "edit settings" on public.trn_settings;
create policy "edit settings" on public.trn_settings for update
  using (public.trn_can('settings')) with check (public.trn_can('settings'));

-- Modules: learners see published ones; writers see everything in their areas.
drop policy if exists "read modules" on public.trn_modules;
create policy "read modules" on public.trn_modules for select using (
  (status = 'published' and public.is_active_member())
  or public.trn_can_edit(id) or public.trn_can_publish(id)
  or (public.trn_can('progress') and public.trn_area_ok(areas)));

drop policy if exists "read drafts" on public.trn_module_drafts;
create policy "read drafts" on public.trn_module_drafts for select using (
  public.trn_can_edit(module_id) or public.trn_can_publish(module_id));

drop policy if exists "read versions" on public.trn_module_versions;
create policy "read versions" on public.trn_module_versions for select using (
  public.trn_can_edit(module_id) or public.trn_can_publish(module_id)
  or exists (select 1 from public.trn_modules m where m.id = module_id and m.published_version_id = trn_module_versions.id
               and m.status = 'published' and public.is_active_member()));

drop policy if exists "read progress" on public.trn_progress;
create policy "read progress" on public.trn_progress for select using (public.trn_can_see_progress(member_id, module_id));

grant select on public.trn_perms, public.trn_module_drafts, public.trn_module_versions, public.trn_progress, public.trn_modules to authenticated;
grant select, insert, update, delete on public.trn_role_defaults, public.trn_perm_overrides, public.trn_member_areas to authenticated;
grant select, update on public.trn_settings to authenticated;

grant execute on function
  public.trn_can(text, uuid), public.trn_my_perms(uuid), public.trn_areas_of(uuid), public.trn_area_ok(text[]),
  public.trn_can_edit(uuid), public.trn_can_publish(uuid), public.trn_can_see_progress(uuid, uuid),
  public.trn_create_module(text, text[]), public.trn_lock(uuid, boolean), public.trn_save_draft(uuid, jsonb),
  public.trn_publish(uuid, text), public.trn_request_review(uuid, text, boolean), public.trn_set_status(uuid, text),
  public.trn_restore_version(uuid), public.trn_delete_module(uuid), public.trn_view_section(uuid, text),
  public.trn_heartbeat(uuid, int)
to authenticated;
revoke execute on function public.trn_apply_meta(uuid, jsonb) from public, anon, authenticated;

-- ============================================================
-- 10. Files (private bucket 'training')
--   modules/{module_id}/{uuid}-{filename}   images and attachments
-- Every active member can read (training is members-only, not secret); writers of
-- the module upload and remove.
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit)
values ('training', 'training', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "training read" on storage.objects;
create policy "training read" on storage.objects for select to authenticated using (
  bucket_id = 'training' and public.is_active_member());
drop policy if exists "training upload" on storage.objects;
create policy "training upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'training' and public.trn_can_edit(public.funding_path_id(name, 'modules')));
drop policy if exists "training remove" on storage.objects;
create policy "training remove" on storage.objects for delete to authenticated using (
  bucket_id = 'training' and public.trn_can_edit(public.funding_path_id(name, 'modules')));
