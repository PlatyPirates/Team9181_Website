-- Grants & Sponsors app (portal /portal/sponsors).
-- Run after 0010_calendar_public_list.sql.
--
-- Funders persist across years. A funding item is one ask to one funder in one
-- season (grant, sponsorship, in-kind, matching gift). Everything else hangs off
-- the item: assignees, checklist, dates, Q&A, submissions (insert-only), files,
-- obligations (thank-you queue), handoff notes and an activity log.
--
-- Permissions: role defaults are looked up live (funding_role_key), and a Lead can
-- override any single permission for one person. Team Admins pass every check.
-- Money lives in its own table so view_amounts can hide it with RLS.

-- Needs profile columns from earlier migrations. Stop with a clear message if one is missing.
do $$
declare missing text;
begin
  select string_agg(c, ', ') into missing
  from unnest(array['student_title','mentor_title','lead_title','is_team_admin','status']) c
  where not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'profiles' and column_name = c);
  if missing is not null then
    raise exception 'profiles is missing column(s): %. Run the earlier migrations first (0007_role_tree.sql adds mentor_title, 0009_team_admin_alumni.sql adds is_team_admin).', missing;
  end if;
end $$;

-- ============================================================
-- 1. Permissions
-- ============================================================
create table if not exists public.funding_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);

insert into public.funding_perms (key, label, description, grp, sort) values
  ('view',               'View',              'Open the app, lists, records, files and handoff notes', 'seeing', 10),
  ('view_amounts',       'Amounts',           'See dollar amounts asked, awarded and where it was paid', 'seeing', 20),
  ('view_contacts',      'Contacts',          'See funder contact names, emails and phones', 'seeing', 30),
  ('view_confidential',  'Confidential',      'Open records marked confidential and private funder notes', 'seeing', 40),
  ('suggest',            'Suggest',           'Add a prospect that waits for approval', 'working', 50),
  ('edit_assigned',      'Edit assigned',     'Edit, upload and record submissions on records you are assigned to', 'working', 60),
  ('comment',            'Comment',           'Comment on records you can see', 'working', 70),
  ('create',             'Create',            'Add opportunities directly', 'working', 80),
  ('edit_any',           'Edit any',          'Edit any record you can see, including the confidential switch', 'working', 90),
  ('assign',             'Assign',            'Assign people to records', 'working', 100),
  ('record_decision',    'Record decision',   'Mark awarded or declined, and enter award amounts and payment', 'working', 110),
  ('manage_funders',     'Funders',           'Edit funder profiles, contacts and the website listing', 'working', 120),
  ('approve',            'Approve',           'Approve suggested prospects and access requests', 'running', 130),
  ('delete',             'Archive',           'Archive records and remove files', 'running', 140),
  ('export',             'Export',            'Download the list as CSV', 'running', 150),
  ('settings',           'Settings',          'Season, goal, statuses and checklist templates', 'running', 160),
  ('manage_permissions', 'Permissions',       'Edit this permission grid and per-person overrides', 'running', 170)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

-- role_key: student | student_leader | mentor | mentor_business | parent | lead | lead_finance | team_admin
create or replace function public.funding_role_key(p public.profiles)
returns text language sql stable as $$
  select case
    when p.role = 'lead' and coalesce(p.is_team_admin, false) then 'team_admin'
    when p.role = 'lead' and p.lead_title = 'finance' then 'lead_finance'
    when p.role = 'lead' then 'lead'
    when p.role = 'mentor' and p.mentor_title = 'business' then 'mentor_business'
    when p.role = 'mentor' then 'mentor'
    when p.role = 'student' and p.student_title in ('team_captain','subteam_lead') then 'student_leader'
    when p.role = 'student' then 'student'
    else 'parent'
  end;
$$;

create table if not exists public.funding_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.funding_perms(key) on delete cascade,
  primary key (role_key, perm)
);

insert into public.funding_role_defaults (role_key, perm)
select r, p from (values
  ('student','edit_assigned'), ('student','comment'),
  ('student_leader','view'), ('student_leader','suggest'), ('student_leader','edit_assigned'), ('student_leader','comment'), ('student_leader','assign'),
  ('mentor','view'), ('mentor','view_amounts'), ('mentor','view_contacts'), ('mentor','suggest'), ('mentor','edit_assigned'),
  ('mentor','comment'), ('mentor','assign'), ('mentor','export'),
  ('mentor_business','view'), ('mentor_business','view_amounts'), ('mentor_business','view_contacts'), ('mentor_business','view_confidential'),
  ('mentor_business','suggest'), ('mentor_business','edit_assigned'), ('mentor_business','comment'), ('mentor_business','create'),
  ('mentor_business','edit_any'), ('mentor_business','assign'), ('mentor_business','record_decision'), ('mentor_business','manage_funders'),
  ('mentor_business','export')
) as v(r, p)
on conflict do nothing;

-- Leads, Finance and Team Admin: everything except manage_permissions (Team Admin passes every check anyway).
insert into public.funding_role_defaults (role_key, perm)
select r.k, fp.key from (values ('lead'), ('lead_finance'), ('team_admin')) as r(k)
cross join public.funding_perms fp
where fp.key <> 'manage_permissions' or r.k = 'team_admin'
on conflict do nothing;

create table if not exists public.funding_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.funding_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

-- Does `uid` hold `want`? Active members only. Team Admin always yes.
create or replace function public.funding_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      else coalesce(
        (select o.allow from public.funding_perm_overrides o
          where o.user_id = p.id and o.perm = want
            and (o.expires_on is null or o.expires_on >= current_date)),
        exists (select 1 from public.funding_role_defaults d
                 where d.role_key = public.funding_role_key(p) and d.perm = want))
    end
    from public.profiles p where p.id = uid
  ), false);
$$;

-- Every permission `uid` holds, for the app to show and hide controls.
create or replace function public.funding_my_perms(uid uuid default auth.uid())
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(fp.key order by fp.sort), '{}')
  from public.funding_perms fp
  where public.funding_can(fp.key, uid);
$$;

create table if not exists public.funding_access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  level text not null check (level in ('read','contributor','item')),
  item_id uuid,
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists funding_access_requests_status on public.funding_access_requests(status);

-- ============================================================
-- 2. Settings, statuses, checklist templates
-- ============================================================
create table if not exists public.funding_settings (
  id boolean primary key default true check (id),
  season_start_month int not null default 8 check (season_start_month between 1 and 12),
  season_goal numeric(12,2),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.funding_settings (id) values (true) on conflict do nothing;

-- grp: pipeline | progress | waiting | won | closed  (the collapsible blocks)
-- step: 1 Research, 2 Plan, 3 Draft, 4 Review, 5 Submit, 6 Decision, 7 Follow-up, 8 Handoff notes
create table if not exists public.funding_statuses (
  key text primary key,
  label text not null,
  grp text not null check (grp in ('pipeline','progress','waiting','won','closed')),
  step int not null check (step between 1 and 8),
  color text not null default '#6b1e2a',
  sort int not null default 0,
  is_preset boolean not null default false
);

insert into public.funding_statuses (key, label, grp, step, color, sort, is_preset) values
  ('suggested',   'Suggested',       'pipeline', 1, '#78716c', 5,   true),
  ('prospect',    'Prospect',        'pipeline', 1, '#78716c', 10,  true),
  ('planning',    'Planning',        'pipeline', 2, '#57534e', 20,  true),
  ('drafting',    'Drafting',        'progress', 3, '#1f4e86', 30,  true),
  ('review',      'Internal review', 'progress', 4, '#4338ca', 40,  true),
  ('submitted',   'Submitted',       'waiting',  5, '#b45309', 50,  true),
  ('waitlisted',  'Waitlisted',      'waiting',  6, '#a16207', 60,  true),
  ('awarded',     'Awarded',         'won',      6, '#2f6b3a', 70,  true),
  ('reporting',   'Reporting due',   'won',      7, '#15803d', 80,  true),
  ('completed',   'Completed',       'closed',   8, '#475569', 90,  true),
  ('declined',    'Declined',        'closed',   6, '#9f1d1d', 100, true),
  ('not_pursued', 'Not pursued',     'closed',   1, '#64748b', 110, true),
  ('withdrawn',   'Withdrawn',       'closed',   5, '#64748b', 120, true)
on conflict (key) do nothing;

create table if not exists public.funding_task_templates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('grant','sponsorship','in_kind','matching')),
  label text not null,
  sort int not null default 0
);

insert into public.funding_task_templates (kind, label, sort)
select k, l, s from (values
  ('grant', 'Confirm we are eligible', 10),
  ('grant', 'Get budget numbers from Finance', 20),
  ('grant', 'Collect photos and team stats', 30),
  ('grant', 'Answer the application questions', 40),
  ('grant', 'Mentor review', 50),
  ('grant', 'Submit and record the confirmation', 60),
  ('sponsorship', 'Research the company and find a contact', 10),
  ('sponsorship', 'Draft the sponsorship letter', 20),
  ('sponsorship', 'Attach the sponsor levels one-pager', 30),
  ('sponsorship', 'Mentor review', 40),
  ('sponsorship', 'Send and record it', 50),
  ('sponsorship', 'Follow up after two weeks', 60),
  ('in_kind', 'Agree what is being donated', 10),
  ('in_kind', 'Arrange pickup or delivery', 20),
  ('in_kind', 'Record the value', 30),
  ('in_kind', 'Send a thank-you', 40),
  ('matching', 'Confirm the employer''s match program', 10),
  ('matching', 'Submit the match request', 20),
  ('matching', 'Confirm the match was received', 30)
) as v(k, l, s)
where not exists (select 1 from public.funding_task_templates);

-- ============================================================
-- 3. Funders
-- ============================================================
create table if not exists public.funders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'company' check (kind in ('company','corp_foundation','foundation','government','school','program','community','individual')),
  website text,
  logo_path text,
  focus text,
  connection text,
  restrictions text,
  matching_program boolean not null default false,
  matching_notes text,
  owner_id uuid references public.profiles(id) on delete set null,
  relationship text check (relationship in ('warm','neutral','cold')),
  show_on_site boolean not null default false,
  site_tier text check (site_tier in ('admiral','flagship','captain','first-mate','crew')),
  site_name text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index if not exists funders_name_unique on public.funders (lower(name));

create table if not exists public.funder_contacts (
  id uuid primary key default gen_random_uuid(),
  funder_id uuid not null references public.funders(id) on delete cascade,
  name text not null,
  title text,
  email text,
  phone text,
  preferred text check (preferred in ('email','phone','text','in_person')),
  is_primary boolean not null default false,
  notes text,
  sort int not null default 0
);

create table if not exists public.funder_private (
  funder_id uuid primary key references public.funders(id) on delete cascade,
  notes text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- 4. Funding items
-- ============================================================
create table if not exists public.funding_items (
  id uuid primary key default gen_random_uuid(),
  funder_id uuid not null references public.funders(id) on delete restrict,
  previous_id uuid references public.funding_items(id) on delete set null,
  kind text not null check (kind in ('grant','sponsorship','in_kind','matching')),
  title text not null,
  season text not null,                         -- e.g. '2026-27'
  status text not null default 'prospect' references public.funding_statuses(key) on update cascade,
  priority text not null default 'medium' check (priority in ('high','medium','low')),
  apply_url text,
  account_hint text,
  eligibility text,
  recurring boolean not null default false,
  cadence text check (cadence in ('yearly','twice_yearly','rolling')),
  usual_open_month int check (usual_open_month between 1 and 12),
  usual_due_month int check (usual_due_month between 1 and 12),
  categories text[] not null default '{}',
  confidential boolean not null default false,
  decision text check (decision in ('awarded','partial','declined','waitlisted','withdrawn')),
  decision_date date,
  funds_received_on date,
  period_start date,
  period_end date,
  spending_rules text,
  reviewer_feedback text,
  progress_override int check (progress_override between 0 and 100),
  owner_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists funding_items_funder on public.funding_items(funder_id);
create index if not exists funding_items_season on public.funding_items(season);

create table if not exists public.funding_item_money (
  item_id uuid primary key references public.funding_items(id) on delete cascade,
  amount_min numeric(12,2),
  amount_max numeric(12,2),
  amount_requested numeric(12,2),
  amount_awarded numeric(12,2),
  inkind_value numeric(12,2),
  inkind_desc text,
  paid_to text,
  updated_at timestamptz not null default now()
);

create table if not exists public.funding_assignees (
  item_id uuid not null references public.funding_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'writer' check (role in ('owner','writer','reviewer','data','submitter')),
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (item_id, user_id)
);
create index if not exists funding_assignees_user on public.funding_assignees(user_id);

create table if not exists public.funding_tasks (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  label text not null,
  sort int not null default 0,
  assignee_id uuid references public.profiles(id) on delete set null,
  due_on date,
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null
);
create index if not exists funding_tasks_item on public.funding_tasks(item_id);

create table if not exists public.funding_dates (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  type text not null check (type in ('opens','loi_due','draft_due','app_due','decision','funds','report_due','thanks_due','site_visit','custom')),
  label text,
  on_date date not null,
  at_time time,
  approx boolean not null default false,
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null
);
create index if not exists funding_dates_item on public.funding_dates(item_id);

create table if not exists public.funding_responses (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  sort int not null default 0,
  prompt text not null,
  answer text not null default '',
  limit_value int,
  limit_unit text not null default 'none' check (limit_unit in ('chars','words','none')),
  stage text not null default 'draft' check (stage in ('draft','review','final')),
  in_bank boolean not null default false,
  topics text[] not null default '{}',
  source_id uuid references public.funding_responses(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists funding_responses_item on public.funding_responses(item_id);

create table if not exists public.funding_submissions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  round text not null default 'full' check (round in ('loi','full','revision','report')),
  submitted_at timestamptz not null,
  submitted_by uuid references public.profiles(id) on delete set null,
  method text not null default 'online' check (method in ('online','email','mail','in_person','other')),
  reference text,
  answers jsonb not null default '[]',
  notes jsonb not null default '[]',
  recorded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists funding_submissions_item on public.funding_submissions(item_id);

create table if not exists public.funding_documents (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  submission_id uuid references public.funding_submissions(id) on delete set null,
  tag text not null default 'draft' check (tag in ('draft','supporting','submitted','award_letter','report','receipt','photo','other')),
  title text not null,
  storage_path text,       -- null when it's a link
  link_url text,
  mime text,
  size_bytes bigint,
  version int not null default 1,
  replaces_id uuid references public.funding_documents(id) on delete set null,
  uploaded_by uuid references public.profiles(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (storage_path is not null or link_url is not null)
);
create index if not exists funding_documents_item on public.funding_documents(item_id);

create table if not exists public.funding_obligations (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.funding_items(id) on delete cascade,
  type text not null check (type in ('thanks','logo_robot','logo_shirt','website','social','site_visit','report','custom')),
  label text,
  due_on date,
  owner_id uuid references public.profiles(id) on delete set null,
  done_on date,
  done_by uuid references public.profiles(id) on delete set null,
  proof_url text
);
create index if not exists funding_obligations_item on public.funding_obligations(item_id);

create table if not exists public.funding_retros (
  item_id uuid primary key references public.funding_items(id) on delete cascade,
  went_well text,
  change_next text,
  tips_next_year text,
  hours_spent int check (hours_spent >= 0),
  worth_it int check (worth_it between 1 and 5),
  reapply text check (reapply in ('yes','maybe','no')),
  relationship text check (relationship in ('warm','neutral','cold')),
  written_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.funding_activity (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.funding_items(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  kind text not null check (kind in ('created','status','field','upload','submission','decision','assign','comment','retro')),
  detail jsonb not null default '{}',
  body text
);
create index if not exists funding_activity_item on public.funding_activity(item_id, at desc);

create table if not exists public.funding_saved_views (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  query text not null,
  shared boolean not null default false,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 5. Item access helpers
-- ============================================================
create or replace function public.funding_is_assigned(item uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.funding_assignees a where a.item_id = item and a.user_id = uid);
$$;

create or replace function public.funding_is_owner(item uuid, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.funding_items i where i.id = item and i.owner_id = uid)
      or exists (select 1 from public.funding_assignees a where a.item_id = item and a.user_id = uid and a.role = 'owner');
$$;

create or replace function public.funding_can_view_item(item uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_active_member() and (
    public.funding_is_assigned(item)
    or (public.funding_can('view') and exists (
          select 1 from public.funding_items i
          where i.id = item and (not i.confidential or public.funding_can('view_confidential'))))
  );
$$;

create or replace function public.funding_can_edit_item(item uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.funding_can('edit_any') and public.funding_can_view_item(item))
      or (public.funding_is_assigned(item) and public.funding_can('edit_assigned'));
$$;

-- ============================================================
-- 6. Triggers: owner auto-assign, guards, activity log
-- ============================================================
create or replace function public.funding_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end$$;

drop trigger if exists funders_touch on public.funders;
create trigger funders_touch before update on public.funders for each row execute function public.funding_touch();
drop trigger if exists funding_items_touch on public.funding_items;
create trigger funding_items_touch before update on public.funding_items for each row execute function public.funding_touch();
drop trigger if exists funding_money_touch on public.funding_item_money;
create trigger funding_money_touch before update on public.funding_item_money for each row execute function public.funding_touch();

-- The creator becomes the owner (and an assignee), and the item gets a money row.
create or replace function public.funding_item_before_insert()
returns trigger language plpgsql as $$
begin
  new.owner_id := coalesce(new.owner_id, new.created_by, auth.uid());
  return new;
end$$;

drop trigger if exists funding_item_before_insert on public.funding_items;
create trigger funding_item_before_insert before insert on public.funding_items
  for each row execute function public.funding_item_before_insert();

create or replace function public.funding_item_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null then
    insert into public.funding_assignees (item_id, user_id, role, added_by)
    values (new.id, new.owner_id, 'owner', auth.uid()) on conflict do nothing;
  end if;
  insert into public.funding_item_money (item_id) values (new.id) on conflict do nothing;
  insert into public.funding_activity (item_id, actor_id, kind, detail)
  values (new.id, auth.uid(), 'created', jsonb_build_object('status', new.status, 'previous_id', new.previous_id));
  return new;
end$$;

drop trigger if exists funding_item_created on public.funding_items;
create trigger funding_item_created after insert on public.funding_items
  for each row execute function public.funding_item_created();

-- Guard column-level rules RLS can't express, and log changes.
create or replace function public.funding_item_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  new_grp text; old_grp text;
  changed text[] := '{}';
  col text;
  watch text[] := array['title','kind','season','priority','apply_url','account_hint','eligibility','recurring','cadence',
    'usual_open_month','usual_due_month','categories','confidential','funder_id','owner_id','spending_rules',
    'reviewer_feedback','funds_received_on','period_start','period_end','progress_override'];
begin
  if auth.uid() is null then return new; end if;  -- service role / SQL editor

  select grp into new_grp from public.funding_statuses where key = new.status;
  select grp into old_grp from public.funding_statuses where key = old.status;

  if new.confidential is distinct from old.confidential and not public.funding_can('edit_any') then
    raise exception 'Only people with Edit any can change the confidential switch.';
  end if;
  if new.archived_at is distinct from old.archived_at and not public.funding_can('delete') then
    raise exception 'You don''t have permission to archive records.';
  end if;
  if old.status = 'suggested' and new.status <> 'suggested' and not public.funding_can('approve') then
    raise exception 'A Lead needs to approve this suggestion first.';
  end if;
  if new.status is distinct from old.status and (new_grp = 'won' or new.status = 'declined') and old_grp is distinct from 'won'
     and not public.funding_can('record_decision') then
    raise exception 'Recording a decision needs the Record decision permission.';
  end if;
  if (new.decision is distinct from old.decision or new.decision_date is distinct from old.decision_date
      or new.funds_received_on is distinct from old.funds_received_on
      or new.period_start is distinct from old.period_start or new.period_end is distinct from old.period_end
      or new.spending_rules is distinct from old.spending_rules)
     and not public.funding_can('record_decision') then
    raise exception 'Recording a decision needs the Record decision permission.';
  end if;

  if new.status is distinct from old.status then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.id, auth.uid(), 'status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.decision is distinct from old.decision then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.id, auth.uid(), 'decision', jsonb_build_object('decision', new.decision));
  end if;
  foreach col in array watch loop
    if (to_jsonb(new) -> col) is distinct from (to_jsonb(old) -> col) then
      changed := changed || col;
    end if;
  end loop;
  if array_length(changed, 1) > 0 then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.id, auth.uid(), 'field', jsonb_build_object('fields', to_jsonb(changed)));
  end if;
  return new;
end$$;

drop trigger if exists funding_item_guard on public.funding_items;
create trigger funding_item_guard before update on public.funding_items
  for each row execute function public.funding_item_guard();

create or replace function public.funding_money_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if (new.amount_awarded is distinct from old.amount_awarded or new.inkind_value is distinct from old.inkind_value
      or new.paid_to is distinct from old.paid_to)
     and not public.funding_can('record_decision') then
    raise exception 'Award amounts need the Record decision permission.';
  end if;
  -- Amounts aren't written to the log, so the log never shows money to people without view_amounts.
  insert into public.funding_activity (item_id, actor_id, kind, detail)
  values (new.item_id, auth.uid(), 'field', jsonb_build_object('fields', '["amounts"]'::jsonb));
  return new;
end$$;

drop trigger if exists funding_money_guard on public.funding_item_money;
create trigger funding_money_guard before update on public.funding_item_money
  for each row execute function public.funding_money_guard();

create or replace function public.funding_log_child()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'funding_documents' and tg_op = 'INSERT' then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.item_id, auth.uid(), 'upload', jsonb_build_object('title', new.title, 'tag', new.tag));
  elsif tg_table_name = 'funding_submissions' and tg_op = 'INSERT' then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.item_id, auth.uid(), 'submission', jsonb_build_object('round', new.round, 'method', new.method));
  elsif tg_table_name = 'funding_assignees' and tg_op = 'INSERT' then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.item_id, auth.uid(), 'assign', jsonb_build_object('user_id', new.user_id, 'role', new.role, 'added', true));
  elsif tg_table_name = 'funding_assignees' and tg_op = 'DELETE' then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (old.item_id, auth.uid(), 'assign', jsonb_build_object('user_id', old.user_id, 'role', old.role, 'added', false));
    return old;
  elsif tg_table_name = 'funding_retros' then
    insert into public.funding_activity (item_id, actor_id, kind, detail)
    values (new.item_id, auth.uid(), 'retro', '{}'::jsonb);
  end if;
  return new;
end$$;

drop trigger if exists funding_documents_log on public.funding_documents;
create trigger funding_documents_log after insert on public.funding_documents for each row execute function public.funding_log_child();
drop trigger if exists funding_submissions_log on public.funding_submissions;
create trigger funding_submissions_log after insert on public.funding_submissions for each row execute function public.funding_log_child();
drop trigger if exists funding_assignees_log on public.funding_assignees;
create trigger funding_assignees_log after insert or delete on public.funding_assignees for each row execute function public.funding_log_child();
drop trigger if exists funding_retros_log on public.funding_retros;
create trigger funding_retros_log after insert or update on public.funding_retros for each row execute function public.funding_log_child();

-- Submissions are frozen. Notes are appended through this function only.
create or replace function public.funding_add_submission_note(sub uuid, body text)
returns void language plpgsql security definer set search_path = public as $$
declare item uuid;
begin
  select item_id into item from public.funding_submissions where id = sub;
  if item is null or not public.funding_can_edit_item(item) then
    raise exception 'You can''t add notes to this submission.';
  end if;
  update public.funding_submissions
     set notes = notes || jsonb_build_array(jsonb_build_object('by', auth.uid(), 'at', now(), 'text', left(body, 2000)))
   where id = sub;
end$$;

-- ============================================================
-- 7. Row Level Security
-- ============================================================
alter table public.funding_perms enable row level security;
alter table public.funding_role_defaults enable row level security;
alter table public.funding_perm_overrides enable row level security;
alter table public.funding_access_requests enable row level security;
alter table public.funding_settings enable row level security;
alter table public.funding_statuses enable row level security;
alter table public.funding_task_templates enable row level security;
alter table public.funders enable row level security;
alter table public.funder_contacts enable row level security;
alter table public.funder_private enable row level security;
alter table public.funding_items enable row level security;
alter table public.funding_item_money enable row level security;
alter table public.funding_assignees enable row level security;
alter table public.funding_tasks enable row level security;
alter table public.funding_dates enable row level security;
alter table public.funding_responses enable row level security;
alter table public.funding_submissions enable row level security;
alter table public.funding_documents enable row level security;
alter table public.funding_obligations enable row level security;
alter table public.funding_retros enable row level security;
alter table public.funding_activity enable row level security;
alter table public.funding_saved_views enable row level security;

-- Catalogs: readable by any active member.
drop policy if exists "read perms" on public.funding_perms;
create policy "read perms" on public.funding_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.funding_role_defaults;
create policy "read role defaults" on public.funding_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.funding_role_defaults;
create policy "edit role defaults" on public.funding_role_defaults for all
  using (public.funding_can('manage_permissions')) with check (public.funding_can('manage_permissions'));

drop policy if exists "read overrides" on public.funding_perm_overrides;
create policy "read overrides" on public.funding_perm_overrides for select
  using (user_id = auth.uid() or public.funding_can('manage_permissions'));
drop policy if exists "edit overrides" on public.funding_perm_overrides;
-- Approvers may only hand out what an access request asks for.
create policy "edit overrides" on public.funding_perm_overrides for all
  using (public.funding_can('manage_permissions')
         or (public.funding_can('approve') and perm in ('view','suggest','comment','edit_assigned')))
  with check (public.funding_can('manage_permissions')
         or (public.funding_can('approve') and perm in ('view','suggest','comment','edit_assigned') and allow));

drop policy if exists "read requests" on public.funding_access_requests;
create policy "read requests" on public.funding_access_requests for select
  using (user_id = auth.uid() or public.funding_can('approve'));
drop policy if exists "make request" on public.funding_access_requests;
create policy "make request" on public.funding_access_requests for insert
  with check (user_id = auth.uid() and status = 'pending' and public.is_active_member());
drop policy if exists "decide request" on public.funding_access_requests;
create policy "decide request" on public.funding_access_requests for update
  using (public.funding_can('approve')) with check (public.funding_can('approve'));

drop policy if exists "read settings" on public.funding_settings;
create policy "read settings" on public.funding_settings for select using (public.is_active_member());
drop policy if exists "edit settings" on public.funding_settings;
create policy "edit settings" on public.funding_settings for update
  using (public.funding_can('settings')) with check (public.funding_can('settings'));

drop policy if exists "read statuses" on public.funding_statuses;
create policy "read statuses" on public.funding_statuses for select using (public.is_active_member());
drop policy if exists "edit statuses" on public.funding_statuses;
create policy "edit statuses" on public.funding_statuses for all
  using (public.funding_can('settings')) with check (public.funding_can('settings'));

drop policy if exists "read templates" on public.funding_task_templates;
create policy "read templates" on public.funding_task_templates for select using (public.is_active_member());
drop policy if exists "edit templates" on public.funding_task_templates;
create policy "edit templates" on public.funding_task_templates for all
  using (public.funding_can('settings')) with check (public.funding_can('settings'));

-- Funders: anyone with view, or anyone assigned to one of the funder's records.
drop policy if exists "read funders" on public.funders;
create policy "read funders" on public.funders for select using (
  public.funding_can('view')
  or exists (select 1 from public.funding_items i join public.funding_assignees a on a.item_id = i.id
             where i.funder_id = funders.id and a.user_id = auth.uid())
);
drop policy if exists "add funders" on public.funders;
create policy "add funders" on public.funders for insert with check (
  public.funding_can('manage_funders') or public.funding_can('create') or public.funding_can('suggest')
);
drop policy if exists "edit funders" on public.funders;
create policy "edit funders" on public.funders for update
  using (public.funding_can('manage_funders') or (owner_id = auth.uid() and public.funding_can('view')))
  with check (public.funding_can('manage_funders') or (owner_id = auth.uid() and public.funding_can('view')));

drop policy if exists "read contacts" on public.funder_contacts;
create policy "read contacts" on public.funder_contacts for select using (public.funding_can('view_contacts'));
drop policy if exists "edit contacts" on public.funder_contacts;
create policy "edit contacts" on public.funder_contacts for all
  using (public.funding_can('view_contacts') and (public.funding_can('manage_funders')
         or exists (select 1 from public.funders f where f.id = funder_id and f.owner_id = auth.uid())))
  with check (public.funding_can('view_contacts') and (public.funding_can('manage_funders')
         or exists (select 1 from public.funders f where f.id = funder_id and f.owner_id = auth.uid())));

drop policy if exists "read private" on public.funder_private;
create policy "read private" on public.funder_private for select using (public.funding_can('view_confidential'));
drop policy if exists "edit private" on public.funder_private;
create policy "edit private" on public.funder_private for all
  using (public.funding_can('view_confidential') and public.funding_can('manage_funders'))
  with check (public.funding_can('view_confidential') and public.funding_can('manage_funders'));

-- Items
drop policy if exists "read items" on public.funding_items;
create policy "read items" on public.funding_items for select using (public.funding_can_view_item(id));
drop policy if exists "add items" on public.funding_items;
create policy "add items" on public.funding_items for insert with check (
  created_by = auth.uid() and (
    public.funding_can('create')
    or (public.funding_can('suggest') and status = 'suggested')
  )
  and (not confidential or public.funding_can('edit_any'))
);
drop policy if exists "edit items" on public.funding_items;
create policy "edit items" on public.funding_items for update
  using (public.funding_can_edit_item(id)) with check (public.funding_can_edit_item(id));

drop policy if exists "read money" on public.funding_item_money;
create policy "read money" on public.funding_item_money for select
  using (public.funding_can('view_amounts') and public.funding_can_view_item(item_id));
drop policy if exists "edit money" on public.funding_item_money;
create policy "edit money" on public.funding_item_money for update
  using (public.funding_can('view_amounts') and public.funding_can_edit_item(item_id))
  with check (public.funding_can('view_amounts') and public.funding_can_edit_item(item_id));

-- Children that anyone who can see the item can read, and editors can change.
drop policy if exists "read assignees" on public.funding_assignees;
create policy "read assignees" on public.funding_assignees for select using (public.funding_can_view_item(item_id));
drop policy if exists "add assignees" on public.funding_assignees;
create policy "add assignees" on public.funding_assignees for insert with check (
  public.funding_can_view_item(item_id) and (public.funding_can('assign') or public.funding_is_owner(item_id))
);
drop policy if exists "change assignees" on public.funding_assignees;
create policy "change assignees" on public.funding_assignees for update
  using (public.funding_can_view_item(item_id) and (public.funding_can('assign') or public.funding_is_owner(item_id)))
  with check (public.funding_can_view_item(item_id) and (public.funding_can('assign') or public.funding_is_owner(item_id)));
drop policy if exists "remove assignees" on public.funding_assignees;
create policy "remove assignees" on public.funding_assignees for delete using (
  public.funding_can_view_item(item_id) and (public.funding_can('assign') or public.funding_is_owner(item_id) or user_id = auth.uid())
);

drop policy if exists "read tasks" on public.funding_tasks;
create policy "read tasks" on public.funding_tasks for select using (public.funding_can_view_item(item_id));
drop policy if exists "add tasks" on public.funding_tasks;
create policy "add tasks" on public.funding_tasks for insert with check (public.funding_can_edit_item(item_id));
drop policy if exists "change tasks" on public.funding_tasks;
create policy "change tasks" on public.funding_tasks for update
  using (public.funding_can_edit_item(item_id) or assignee_id = auth.uid())
  with check (public.funding_can_edit_item(item_id) or assignee_id = auth.uid());
drop policy if exists "remove tasks" on public.funding_tasks;
create policy "remove tasks" on public.funding_tasks for delete using (public.funding_can_edit_item(item_id));

drop policy if exists "read dates" on public.funding_dates;
create policy "read dates" on public.funding_dates for select using (public.funding_can_view_item(item_id));
drop policy if exists "edit dates" on public.funding_dates;
create policy "edit dates" on public.funding_dates for all
  using (public.funding_can_edit_item(item_id)) with check (public.funding_can_edit_item(item_id));

drop policy if exists "read responses" on public.funding_responses;
create policy "read responses" on public.funding_responses for select using (public.funding_can_view_item(item_id));
drop policy if exists "edit responses" on public.funding_responses;
create policy "edit responses" on public.funding_responses for all
  using (public.funding_can_edit_item(item_id)) with check (public.funding_can_edit_item(item_id));

-- Submissions: insert only (no update or delete policy). Notes via funding_add_submission_note().
drop policy if exists "read submissions" on public.funding_submissions;
create policy "read submissions" on public.funding_submissions for select using (public.funding_can_view_item(item_id));
drop policy if exists "add submissions" on public.funding_submissions;
create policy "add submissions" on public.funding_submissions for insert
  with check (public.funding_can_edit_item(item_id) and recorded_by = auth.uid());

drop policy if exists "read documents" on public.funding_documents;
create policy "read documents" on public.funding_documents for select using (public.funding_can_view_item(item_id));
drop policy if exists "add documents" on public.funding_documents;
create policy "add documents" on public.funding_documents for insert
  with check (public.funding_can_edit_item(item_id) and uploaded_by = auth.uid());
drop policy if exists "change documents" on public.funding_documents;
create policy "change documents" on public.funding_documents for update
  using (public.funding_can_edit_item(item_id)) with check (public.funding_can_edit_item(item_id));

drop policy if exists "read obligations" on public.funding_obligations;
create policy "read obligations" on public.funding_obligations for select using (public.funding_can_view_item(item_id));
drop policy if exists "edit obligations" on public.funding_obligations;
create policy "edit obligations" on public.funding_obligations for all
  using (public.funding_can_edit_item(item_id) or owner_id = auth.uid())
  with check (public.funding_can_edit_item(item_id) or owner_id = auth.uid());

drop policy if exists "read retros" on public.funding_retros;
create policy "read retros" on public.funding_retros for select using (public.funding_can_view_item(item_id));
drop policy if exists "edit retros" on public.funding_retros;
create policy "edit retros" on public.funding_retros for all
  using (public.funding_can_edit_item(item_id)) with check (public.funding_can_edit_item(item_id));

drop policy if exists "read activity" on public.funding_activity;
create policy "read activity" on public.funding_activity for select using (public.funding_can_view_item(item_id));
drop policy if exists "add comment" on public.funding_activity;
create policy "add comment" on public.funding_activity for insert with check (
  kind = 'comment' and actor_id = auth.uid() and public.funding_can('comment') and public.funding_can_view_item(item_id)
);
drop policy if exists "remove own comment" on public.funding_activity;
create policy "remove own comment" on public.funding_activity for delete using (
  kind = 'comment' and (actor_id = auth.uid() or public.funding_can('delete'))
);

drop policy if exists "read views" on public.funding_saved_views;
create policy "read views" on public.funding_saved_views for select using (owner_id = auth.uid() or (shared and public.funding_can('view')));
drop policy if exists "own views" on public.funding_saved_views;
create policy "own views" on public.funding_saved_views for all
  using (owner_id = auth.uid() or public.funding_can('settings'))
  with check (owner_id = auth.uid() and (not shared or public.funding_can('settings')));

-- ============================================================
-- 8. File storage (private bucket 'funding')
--   items/{item_id}/{uuid}/{filename}   record files
--   funders/{funder_id}/{uuid}-{name}   logos
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('funding', 'funding', false, 26214400, array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/plain', 'text/csv', 'application/rtf',
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml', 'image/heic'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.funding_path_id(object_name text, prefix text)
returns uuid language sql immutable as $$
  select case when split_part(object_name, '/', 1) = prefix
               and split_part(object_name, '/', 2) ~ '^[0-9a-f-]{36}$'
              then split_part(object_name, '/', 2)::uuid end;
$$;

drop policy if exists "funding read" on storage.objects;
create policy "funding read" on storage.objects for select to authenticated using (
  bucket_id = 'funding' and (
    public.funding_can_view_item(public.funding_path_id(name, 'items'))
    or (public.funding_path_id(name, 'funders') is not null and public.funding_can('view'))
  )
);
drop policy if exists "funding upload" on storage.objects;
create policy "funding upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'funding' and (
    public.funding_can_edit_item(public.funding_path_id(name, 'items'))
    or (public.funding_path_id(name, 'funders') is not null and public.funding_can('manage_funders'))
  )
);
drop policy if exists "funding delete" on storage.objects;
create policy "funding delete" on storage.objects for delete to authenticated using (
  bucket_id = 'funding' and public.funding_can('delete')
);
