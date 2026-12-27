-- 0104: Pit Crew (/pit-crew), the Drive Team badge, and who may do what in the pit.
-- Run after 0102. Safe to run more than once. If 0009, 0075, 0080, 0082, 0084 or 0097 is ever run again, run this file again after it.
--
-- Robot problems, the before-match checklist and repair history. Phones and tablets save on the device first and send a list of
-- changes to sct_crew_send(); every change has an id made on the device, so sending it twice does nothing the second time.

-- ============================================================
-- 1. The Drive Team badge: students and mentors, on top of their role, like Alumni
-- ============================================================
alter table public.profiles add column if not exists is_drive_team boolean not null default false;

create or replace function public.profiles_normalize()
returns trigger language plpgsql as $$
begin
  new.username := lower(trim(new.username));
  new.email := lower(trim(new.email));
  new.updated_at := now();
  if new.role <> 'lead' then new.lead_title := null; new.is_team_admin := false; end if;
  if new.role <> 'student' then new.student_title := null; end if;
  if new.role <> 'mentor' then new.mentor_title := null; new.is_alumni := false; end if;
  if new.role <> 'parent' then new.has_student := null; end if;
  if new.role not in ('student', 'mentor') then new.is_drive_team := false; end if;
  return new;
end$$;

-- ============================================================
-- 2. Permissions. "drive_team" is one more column in Competition's role table: people with the badge have
--    what their role has, plus what that column has.
-- ============================================================
alter table public.sct_role_defaults drop constraint if exists sct_role_defaults_role_key_check;
alter table public.sct_role_defaults add constraint sct_role_defaults_role_key_check
  check (role_key in ('student','student_leader','team_captain','drive_team','mentor','mentor_business','parent','lead','lead_finance','team_admin'));

do $$
declare first boolean := not exists (select 1 from public.sct_perms where key = 'pit_view');
begin
  insert into public.sct_perms (key, label, description, grp, sort) values
    ('pit_view',         'See Pit Crew',       'See robot problems, the before-match checklist and repair history. Without it, phones and tablets get the small pit screen', 'seeing', 22),
    ('pit_edit',         'Pit Crew entries',   'Add and fix robot problems, tick the checklist, and pick batteries', 'working', 24),
    ('pit_approve',      'Approve reports',    'Accept or turn down robot problems that other members report, and remove wrong entries', 'working', 26),
    ('pit_setup',        'Pit Crew setup',     'Change the checklist and the list of robot parts, and let a paired tablet be used for Pit Crew', 'running', 52),
    ('give_drive_badge', 'Drive Team badge',   'Give students and mentors the Drive Team badge, or take it away', 'running', 54)
  on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;
  if first then
    insert into public.sct_role_defaults (role_key, perm)
    select r, p from (values ('lead'), ('lead_finance'), ('team_admin')) as rr(r) cross join (values ('pit_view'), ('pit_edit'), ('pit_approve'), ('pit_setup'), ('give_drive_badge')) as pp(p)
    union all select 'drive_team', p from (values ('open_app'), ('see_data'), ('pit_view'), ('pit_edit'), ('pit_approve')) as pp(p)
    on conflict do nothing;
  end if;
end $$;

create or replace function public.sct_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.sct_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.sct_role_defaults d where d.perm = want
      and (d.role_key = public.evt_role_key(p) or (d.role_key = 'drive_team' and p.is_drive_team))));
$$;

-- 0009's guard, and the badge has a permission of its own.
create or replace function public.profiles_guard_self_edit()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_lead() then
    if new.role is distinct from old.role
       or new.status is distinct from old.status
       or new.lead_title is distinct from old.lead_title
       or new.student_title is distinct from old.student_title
       or new.mentor_title is distinct from old.mentor_title
       or new.has_student is distinct from old.has_student
       or new.is_team_admin is distinct from old.is_team_admin
       or new.is_alumni is distinct from old.is_alumni
       or new.username is distinct from old.username
       or new.email is distinct from old.email
       or new.subteam is distinct from old.subteam
       or new.subteams is distinct from old.subteams
       or new.first_season is distinct from old.first_season
       or new.photo_auto_approve is distinct from old.photo_auto_approve
       or (new.photo_status is distinct from old.photo_status
           and new.photo_path is not distinct from old.photo_path) then
      raise exception 'Only a Lead can change role, status, titles, username, email, subteams, first season, or photo approval.';
    end if;
  end if;
  if auth.uid() is not null and new.is_drive_team is distinct from old.is_drive_team and not public.sct_can('give_drive_badge') then
    raise exception 'You don''t have permission to change the Drive Team badge.';
  end if;
  return new;
end$$;

-- Badge changes show in Settings > Permissions > History.
create or replace function public.sct_badge_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.perm_log_add('scouting', auth.uid(), new.id, null, 'Drive Team badge', case when old.is_drive_team then 'on' else 'off' end, case when new.is_drive_team then 'on' else 'off' end);
  return null;
end $$;
drop trigger if exists sct_badge_log on public.profiles;
create trigger sct_badge_log after update on public.profiles for each row when (old.is_drive_team is distinct from new.is_drive_team) execute function public.sct_badge_log();

-- ============================================================
-- 3. Tables. Read and written only through the functions below.
-- ============================================================
alter table public.sct_devices add column if not exists crew boolean not null default false;

create table if not exists public.sct_problems (
  id uuid primary key,             -- made on the device
  event_id uuid references public.sct_events(id) on delete set null,
  match_key text check (match_key ~ '^[pqe][0-9]{1,3}r?$'),
  title text not null check (length(trim(title)) between 1 and 120),
  detail text check (length(detail) <= 2000),
  area text check (length(area) <= 40),
  severity text not null check (severity in ('stop', 'care', 'time')),   -- can't play, play with care, fix when there's time
  status text not null check (status in ('waiting', 'open', 'fixed', 'declined')),   -- waiting = a member's report nobody has accepted yet
  who uuid[] not null default '{}' check (cardinality(who) <= 20),
  by_id uuid references public.profiles(id) on delete set null,
  by_name text,
  made_at timestamptz not null default now(),
  decided_by text,
  reason text check (length(reason) <= 500),
  fixed_at timestamptz,
  fixed_by text,
  fix text check (length(fix) <= 1000),
  task_id uuid references public.tsk_tasks(id) on delete set null
);
create index if not exists sct_problems_status on public.sct_problems (status, made_at desc);
create index if not exists sct_problems_by on public.sct_problems (by_id, made_at desc);

create table if not exists public.sct_problem_notes (
  id uuid primary key,             -- made on the device
  problem_id uuid not null references public.sct_problems(id) on delete cascade,
  kind text not null check (kind in ('note', 'photo', 'part')),
  body text check (length(body) <= 1000),   -- the note, or the part's name
  path text unique,
  part_id uuid references public.inv_parts(id) on delete set null,
  qty numeric check (qty > 0 and qty <= 10000),
  from_stock boolean not null default false,
  by_name text,
  at timestamptz not null default now()
);
create index if not exists sct_problem_notes_problem on public.sct_problem_notes (problem_id, at);

create table if not exists public.sct_crew_items (
  id uuid primary key default gen_random_uuid(),
  text text not null check (length(trim(text)) between 1 and 120),
  sort int not null default 0,
  removed_at timestamptz
);
-- A tick belongs to one match, so every match starts with an empty list.
create table if not exists public.sct_crew_ticks (
  event_id uuid not null references public.sct_events(id) on delete cascade,
  match_key text not null check (match_key ~ '^[pqe][0-9]{1,3}r?$'),
  item_id uuid not null references public.sct_crew_items(id) on delete cascade,
  by_name text,
  at timestamptz not null default now(),
  primary key (event_id, match_key, item_id)
);
create table if not exists public.sct_crew_settings (
  id boolean primary key default true check (id),
  areas text[] not null
);
-- Changes that already arrived, by the id the device gave them.
create table if not exists public.sct_crew_done (id uuid primary key, at timestamptz not null default now());

insert into public.sct_crew_settings (areas) values (array['Drivetrain','Bumpers','Intake','Shooter','Arm or lift','Climber','Electrical','Pneumatics','Sensors and cameras','Code','Driver station','Other']) on conflict (id) do nothing;
insert into public.sct_crew_items (text, sort)
select t, n from unnest(array['Charged battery in, strapped down and plugged in','Bumpers on, tight, and the right color','Bolts and wheels checked, nothing loose','No loose or pinched wires','Radio on with its lights right','Robot code running, no red lights','Autonomous picked with the drive team','Driver station laptop charged, controllers plugged in']) with ordinality x(t, n)
 where not exists (select 1 from public.sct_crew_items);

do $$ declare t text; begin
  foreach t in array array['sct_problems','sct_problem_notes','sct_crew_items','sct_crew_ticks','sct_crew_settings','sct_crew_done'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ============================================================
-- 4. Who may do what
-- ============================================================
-- A paired tablet that's allowed to be used for Pit Crew can see and add entries, but not approve or set things up.
create or replace function public.sct_crew_can(p_token text, want text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_token is not null then want in ('pit_view', 'pit_edit') and coalesce((public.sct_device_by_token(p_token)).crew, false) else public.sct_can(want) end;
$$;
-- Batteries: paired pit screens as before, and members who may add Pit Crew entries.
create or replace function public.sct_pit_edits(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when p_token is not null then (public.sct_device_by_token(p_token)).id is not null else public.sct_can('pit_edit') end;
$$;
create or replace function public.sct_crew_name(p_token text)
returns text language sql stable security definer set search_path = public as $$
  select case when p_token is not null then (public.sct_device_by_token(p_token)).name
    else (select coalesce(nullif(trim(p.full_name), ''), p.username) from public.profiles p where p.id = auth.uid() and p.status = 'active') end;
$$;

-- Photos of problems: pit/{problem}/{uuid}.jpg in the private 'scouting' bucket.
create or replace function public.sct_file_ok(p_name text, p_write boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select case when public.funding_path_id(p_name, 'pit') is not null then exists (
      select 1 from public.sct_problems b where b.id = public.funding_path_id(p_name, 'pit')
        and (public.sct_can(case when p_write then 'pit_edit' else 'pit_view' end) or (b.by_id = auth.uid() and public.is_active_member() and (not p_write or b.status = 'waiting'))))
    when p_write then public.sct_can('open_app') and public.funding_path_id(p_name, 'events') is not null
    else public.sct_can('see_data') end;
$$;
drop policy if exists "scouting read" on storage.objects;
create policy "scouting read" on storage.objects for select to authenticated using (bucket_id = 'scouting' and public.sct_file_ok(name, false));
drop policy if exists "scouting upload" on storage.objects;
create policy "scouting upload" on storage.objects for insert to authenticated with check (bucket_id = 'scouting' and public.sct_file_ok(name, true));

-- 0084's file_can(), and photos of robot problems.
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker set search_path = public as $$
  select coalesce(p_op in ('select', 'insert', 'delete') and case p_bucket
    when 'avatars' then public.can_edit_profile(public.avatar_owner(p_name))

    when 'funding' then case p_op
      when 'select' then public.funding_can_view_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('view'))
      when 'insert' then public.funding_can_edit_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('manage_funders'))
      else public.funding_can('delete') end

    when 'finance' then case p_op
      when 'select' then public.fin_can_see_expense(public.funding_path_id(p_name, 'receipts'))
      else public.fin_can_attach_expense(public.funding_path_id(p_name, 'receipts')) end

    when 'purchases' then case p_op
      when 'select' then public.pur_can_see(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
        or (public.funding_path_id(p_name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
      else public.pur_can_attach(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and public.pur_can('order'))
        or (public.funding_path_id(p_name, 'vendors') is not null and public.pur_can('manage_vendors')) end

    when 'training' then case p_op
      when 'select' then (split_part(p_name, '/', 1) <> 'evidence' and public.is_active_member())
        or public.trn_evidence_ok(p_name, false)
      when 'insert' then public.trn_can_edit(public.funding_path_id(p_name, 'modules'))
        or public.trn_evidence_ok(p_name, true)
      else public.trn_can_edit(public.funding_path_id(p_name, 'modules')) end

    when 'attendance' then (storage.foldername(p_name))[1] = auth.uid()::text

    when 'inventory' then case p_op
      when 'select' then public.inv_can('open_app')
      when 'insert' then public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')
      else public.inv_can('edit_parts') end

    when 'tasks' then case p_op
      when 'select' then public.tsk_sees_task(public.funding_path_id(p_name, 'tasks'))
      when 'insert' then public.tsk_works(public.funding_path_id(p_name, 'tasks'))
      else false end

    when 'scouting' then case p_op
      when 'select' then public.sct_file_ok(p_name, false)
      when 'insert' then public.sct_file_ok(p_name, true)
      else false end

    when 'documentation' then public.doc_file_can(p_name, p_op)

    else false end, false);
$$;

-- ============================================================
-- 5. What the Pit Crew screen shows
-- ============================================================
create or replace function public.sct_problem_json(b public.sct_problems)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'event', b.event_id, 'eventName', (select e.name from public.sct_events e where e.id = b.event_id), 'match', b.match_key,
    'title', b.title, 'detail', b.detail, 'area', b.area, 'severity', b.severity, 'status', b.status, 'who', to_jsonb(b.who), 'by', b.by_name, 'at', b.made_at,
    'decidedBy', b.decided_by, 'reason', b.reason, 'fixedAt', b.fixed_at, 'fixedBy', b.fixed_by, 'fix', b.fix,
    'task', (select jsonb_build_object('n', t.number, 'done', t.closed_at is not null) from public.tsk_tasks t where t.id = b.task_id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'body', n.body, 'path', n.path, 'qty', n.qty, 'stock', n.from_stock, 'by', n.by_name, 'at', n.at) order by n.at, n.id), '[]') from public.sct_problem_notes n where n.problem_id = b.id));
$$;

-- Everyone with an account gets enough to report a problem and follow their own reports. The rest needs See Pit Crew.
create or replace function public.sct_crew(p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me text := public.sct_crew_name(p_token); ev uuid := (select id from public.sct_events where active);
  v boolean := public.sct_crew_can(p_token, 'pit_view'); a boolean := public.sct_crew_can(p_token, 'pit_approve'); r jsonb;
begin
  if me is null then return case when p_token is null then null else jsonb_build_object('unpaired', true) end; end if;
  r := jsonb_build_object('me', me, 'id', case when p_token is null then auth.uid() end,
    'can', jsonb_build_object('view', v, 'edit', v and public.sct_crew_can(p_token, 'pit_edit'), 'approve', v and a, 'pit', p_token is not null or public.sct_can('open_app'),
      'stock', p_token is null and public.inv_can('move_stock'), 'tasks', p_token is null and public.tsk_can('view')),
    'event', (select jsonb_build_object('id', e.id, 'name', e.name, 'starts', e.starts_on, 'ends', e.ends_on) from public.sct_events e where e.id = ev),
    'matches', (select coalesce(jsonb_agg(m.key order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]') from public.sct_matches m where m.event_id = ev and 9181 = any (m.teams)),
    'areas', (select to_jsonb(s.areas) from public.sct_crew_settings s),
    'mine', case when p_token is null then (select coalesce(jsonb_agg(public.sct_problem_json(q) order by q.made_at desc), '[]') from (select * from public.sct_problems where by_id = auth.uid() and (not v or status in ('waiting', 'declined')) order by made_at desc limit 20) q) else '[]' end);
  if not v then return r; end if;
  return r || jsonb_build_object(
    'problems', (select coalesce(jsonb_agg(public.sct_problem_json(q) order by q.made_at desc), '[]') from (
      (select * from public.sct_problems where status = 'open' or (a and status = 'waiting')) union all (select * from public.sct_problems where status = 'fixed' order by fixed_at desc limit 300)) q),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'text', i.text) order by i.sort, i.id), '[]') from public.sct_crew_items i where i.removed_at is null),
    'ticks', (select coalesce(jsonb_agg(jsonb_build_array(t.match_key, t.item_id, t.by_name)), '[]') from public.sct_crew_ticks t where t.event_id = ev),
    -- The badge, the role table and personal permissions, looked up together instead of person by person.
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(trim(p.full_name), ''), p.username), 'drive', p.is_drive_team) order by p.is_drive_team desc, p.full_name), '[]') from public.profiles p
      where p.status = 'active' and (p.is_drive_team
        or public.evt_role_key(p) in (select d.role_key from public.sct_role_defaults d where d.perm = 'pit_edit')
        or p.id in (select o.user_id from public.sct_perm_overrides o where o.perm = 'pit_edit' and o.allow and (o.expires_on is null or o.expires_on >= current_date))
        or p.id in (select unnest(b.who) from public.sct_problems b where b.status = 'open'))));
end $$;

-- ============================================================
-- 6. Changes, one at a time
-- ============================================================
create or replace function public.sct_crew_op(p_token text, o jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare me text := public.sct_crew_name(p_token); k text := o->>'k'; pid uuid := (o->>'problem')::uuid; b public.sct_problems; to_b public.sct_problems; crew boolean := public.sct_crew_can(p_token, 'pit_edit');
  -- When it happened on the device. A clock that's ahead or far behind isn't believed.
  t timestamptz := least(now(), greatest(now() - interval '14 days', to_timestamp((o->>'at')::numeric / 1000)));
begin
  if k = 'add' then
    if not crew and (p_token is not null or not public.is_active_member()) then raise exception 'You don''t have permission to do that.'; end if;
    if not crew and (select count(*) from public.sct_problems where by_id = auth.uid() and status = 'waiting') >= 10 then raise exception 'You already have 10 reports waiting. Someone on the pit crew has to look at those first.'; end if;
    insert into public.sct_problems (id, event_id, match_key, title, detail, area, severity, status, who, by_id, by_name, made_at)
    values (pid, (select e.id from public.sct_events e where e.id = nullif(o->>'event', '')::uuid), nullif(o->>'match', ''), left(trim(o->>'title'), 120), nullif(left(trim(o->>'detail'), 2000), ''), nullif(left(trim(o->>'area'), 40), ''),
      o->>'severity', case when crew then 'open' else 'waiting' end, '{}', case when p_token is null then auth.uid() end, me, t) on conflict (id) do nothing;
    return;
  end if;
  if k = 'use' then
    perform public.sct_pit_use(p_token, (o->>'event')::uuid, o->>'match', nullif(o->>'battery', '')::uuid, (o->>'before')::numeric, (o->>'after')::numeric, array(select jsonb_array_elements_text(coalesce(nullif(o->'trouble', 'null'), '[]'))), o->>'note');
    return;
  end if;
  if k = 'tick' then
    if not crew then raise exception 'You don''t have permission to do that.'; end if;
    if (o->>'on')::boolean then
      insert into public.sct_crew_ticks (event_id, match_key, item_id, by_name, at) select (o->>'event')::uuid, o->>'match', i.id, me, t from public.sct_crew_items i where i.id = (o->>'item')::uuid on conflict do nothing;
    else delete from public.sct_crew_ticks where event_id = (o->>'event')::uuid and match_key = o->>'match' and item_id = (o->>'item')::uuid; end if;
    return;
  end if;

  select * into b from public.sct_problems where id = pid for update;
  if b.id is null then raise exception 'That problem isn''t there any more.'; end if;
  if k in ('approve', 'decline') then
    if not public.sct_crew_can(p_token, 'pit_approve') then raise exception 'You don''t have permission to do that.'; end if;
    -- Someone else got to it first: their answer stays.
    if k = 'approve' then
      update public.sct_problems set status = 'open', decided_by = me, severity = coalesce(o->>'severity', severity), area = coalesce(nullif(o->>'area', ''), area) where id = pid and status = 'waiting';
    elsif nullif(o->>'same', '') is not null and b.status = 'waiting' then
      select * into to_b from public.sct_problems where id = (o->>'same')::uuid and status in ('open', 'fixed') and id <> pid;
      if to_b.id is null then raise exception 'That problem isn''t there any more.'; end if;
      insert into public.sct_problem_notes (id, problem_id, kind, body, by_name, at) values (gen_random_uuid(), to_b.id, 'note', left('Also reported: ' || b.title || coalesce('. ' || b.detail, ''), 1000), b.by_name, b.made_at);
      update public.sct_problems set status = 'declined', decided_by = me, reason = left('Already on the list as “' || to_b.title || '”', 500) where id = pid;
    else
      update public.sct_problems set status = 'declined', decided_by = me, reason = nullif(left(trim(o->>'reason'), 500), '') where id = pid and status in ('waiting', 'open');
    end if;
    return;
  end if;
  if k = 'photo' then
    if not (crew or (b.by_id = auth.uid() and b.status = 'waiting')) then raise exception 'You don''t have permission to do that.'; end if;
    if o->>'path' not like 'pit/' || pid || '/%' then raise exception 'That photo is in the wrong place.'; end if;
    insert into public.sct_problem_notes (id, problem_id, kind, path, by_name, at) values ((o->>'id')::uuid, pid, 'photo', o->>'path', me, t) on conflict do nothing;
    return;
  end if;

  if not crew then raise exception 'You don''t have permission to do that.'; end if;
  case k
    when 'edit' then
      update public.sct_problems set title = left(trim(o->>'title'), 120), detail = nullif(left(trim(o->>'detail'), 2000), ''), area = nullif(left(trim(o->>'area'), 40), ''), severity = o->>'severity', match_key = nullif(o->>'match', '') where id = pid;
    when 'take' then
      if not exists (select 1 from public.profiles where id = (o->>'person')::uuid and status = 'active') then raise exception 'That person isn''t on the team list any more.'; end if;
      update public.sct_problems set who = case when (o->>'on')::boolean then array_append(array_remove(who, (o->>'person')::uuid), (o->>'person')::uuid) else array_remove(who, (o->>'person')::uuid) end where id = pid;
    when 'fix' then
      if (o->>'on')::boolean then
        update public.sct_problems set status = 'fixed', fixed_at = t, fixed_by = me, fix = nullif(left(trim(o->>'note'), 1000), '') where id = pid and status = 'open';
      else update public.sct_problems set status = 'open', fixed_at = null, fixed_by = null where id = pid and status = 'fixed'; end if;
    when 'note' then
      insert into public.sct_problem_notes (id, problem_id, kind, body, by_name, at) values ((o->>'id')::uuid, pid, 'note', left(trim(o->>'text'), 1000), me, t) on conflict do nothing;
    when 'part' then
      -- Inventory checks its own permission, and that there are enough.
      if (o->>'stock')::boolean then perform public.inv_move((o->>'part')::uuid, null, (o->>'qty')::numeric, 'take', 'Robot repair', null, left('Pit Crew: ' || b.title, 200)); end if;
      insert into public.sct_problem_notes (id, problem_id, kind, body, part_id, qty, from_stock, by_name, at)
      values ((o->>'id')::uuid, pid, 'part', left(trim(o->>'name'), 200), (select i.id from public.inv_parts i where i.id = nullif(o->>'part', '')::uuid), (o->>'qty')::numeric, coalesce((o->>'stock')::boolean, false), me, t);
    else raise exception 'This page is out of date. Reload it.';
  end case;
end $$;

-- Takes a list of changes in order. One that can't be saved doesn't stop the others; the device hears why.
create or replace function public.sct_crew_send(p_token text, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o jsonb; ok jsonb := '[]'; bad jsonb := '{}'; op_id uuid;
begin
  if public.sct_crew_name(p_token) is null then return jsonb_build_object('unpaired', true); end if;
  if jsonb_array_length(p_ops) > 100 then raise exception 'Too many changes at once.'; end if;
  for o in select * from jsonb_array_elements(p_ops) loop
    op_id := (o->>'id')::uuid;
    begin
      insert into public.sct_crew_done (id) values (op_id) on conflict do nothing;
      if found then perform public.sct_crew_op(p_token, o); end if;
      ok := ok || to_jsonb(op_id);
    exception
      when raise_exception then bad := bad || jsonb_build_object(op_id::text, sqlerrm);
      when foreign_key_violation or check_violation or not_null_violation or invalid_text_representation then bad := bad || jsonb_build_object(op_id::text, 'Something in this entry didn''t look right, so it wasn''t saved.');
    end;
  end loop;
  delete from public.sct_crew_done where at < now() - interval '60 days';
  return jsonb_build_object('ok', ok, 'bad', bad);
end $$;

-- ============================================================
-- 7. Tasks and Inventory
-- ============================================================
create or replace function public.sct_crew_boards()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.sct_can('pit_edit') and public.tsk_can('view') then (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name), '[]') from public.tsk_boards b where b.archived_at is null and public.tsk_sees(b.id)) else '[]' end;
$$;

-- Puts a problem that isn't fixed on a Tasks board. Tasks' own rules decide if it's a task or an idea for that board.
create or replace function public.sct_problem_task(p_problem uuid, p_board uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.sct_problems; r jsonb;
begin
  perform public.sct_need('pit_edit');
  select * into b from public.sct_problems where id = p_problem and status = 'open' for update;
  if b.id is null then raise exception 'That problem isn''t open any more.'; end if;
  if b.task_id is not null then return (select jsonb_build_object('n', number, 'idea', false) from public.tsk_tasks where id = b.task_id); end if;
  r := public.tsk_create(jsonb_build_object('board', p_board, 'title', 'Fix: ' || b.title, 'priority', case b.severity when 'stop' then 'high' else 'normal' end,
    'body', concat_ws(E'\n\n', b.detail, 'From Pit Crew' || coalesce(', ' || b.area, '') || coalesce(', ' || (select e.name from public.sct_events e where e.id = b.event_id), '') || '.',
      (select string_agg('- ' || n.body, E'\n' order by n.at) from public.sct_problem_notes n where n.problem_id = b.id and n.kind = 'note'))));
  update public.sct_problems set task_id = (r->>'id')::uuid where id = p_problem;
  return r;
end $$;

create or replace function public.sct_find_parts(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.sct_can('pit_edit') and public.inv_can('open_app') then (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
    select id, code, ipn, name, unit, available as free, track_pieces as pieces from public.inv_parts
     where archived_at is null and length(trim(p_q)) > 0
       and (position(lower(trim(p_q)) in lower(name)) > 0 or position(lower(trim(p_q)) in lower(coalesce(ipn, ''))) > 0 or position(lower(trim(p_q)) in lower(code)) > 0 or position(lower(trim(p_q)) in lower(coalesce(part_no, ''))) > 0)
     order by (lower(trim(p_q)) in (lower(ipn), lower(code))) desc nulls last, name limit 12) q) else '[]' end;
$$;

-- ============================================================
-- 8. Setup: the checklist, the robot's parts, the badge, and tablets
-- ============================================================
create or replace function public.sct_crew_setup_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', case when public.sct_can('pit_setup') then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'text', i.text) order by i.sort, i.id), '[]') from public.sct_crew_items i where i.removed_at is null) end,
    'areas', case when public.sct_can('pit_setup') then (select to_jsonb(s.areas) from public.sct_crew_settings s) end,
    'people', case when public.sct_can('give_drive_badge') then (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(trim(p.full_name), ''), p.username), 'role', p.role, 'student_title', p.student_title, 'mentor_title', p.mentor_title, 'is_alumni', p.is_alumni, 'on', p.is_drive_team)
      order by p.role desc, p.full_name), '[]') from public.profiles p where p.status = 'active' and p.role in ('student', 'mentor')) end);
$$;

create or replace function public.sct_crew_setup(p_items jsonb, p_areas text[])
returns void language plpgsql security definer set search_path = public as $$
declare x jsonb; n int := 0; keep uuid[] := '{}'; one uuid;
begin
  perform public.sct_need('pit_setup');
  if jsonb_array_length(p_items) > 40 then raise exception 'Keep the checklist to 40 lines.'; end if;
  if coalesce(cardinality(p_areas), 0) not between 1 and 40 or exists (select 1 from unnest(p_areas) a where length(trim(a)) not between 1 and 40) then raise exception 'Give 1 to 40 robot parts, each up to 40 letters.'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    n := n + 1; one := null;
    if nullif(x->>'id', '') is not null then update public.sct_crew_items set text = trim(x->>'text'), sort = n where id = (x->>'id')::uuid and removed_at is null returning id into one; end if;
    if one is null then insert into public.sct_crew_items (text, sort) values (trim(x->>'text'), n) returning id into one; end if;
    keep := keep || one;
  end loop;
  update public.sct_crew_items set removed_at = now() where removed_at is null and id <> all (keep);
  update public.sct_crew_settings set areas = array(select trim(a) from unnest(p_areas) a);
end $$;

create or replace function public.sct_drive_set(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('give_drive_badge');
  update public.profiles set is_drive_team = p_on where id = p_user and status = 'active' and role in ('student', 'mentor');
  if not found then raise exception 'Only active students and mentors can have the Drive Team badge.'; end if;
end $$;

create or replace function public.sct_pit_crew(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('tablets'); perform public.sct_need('pit_setup');
  update public.sct_devices set crew = p_on where id = p_id and revoked_at is null;
end $$;

-- For the number on the Competition tile.
create or replace function public.sct_crew_waiting()
returns int language sql stable security definer set search_path = public as $$
  select case when public.sct_can('pit_approve') then (select count(*)::int from public.sct_problems where status = 'waiting') else 0 end;
$$;

-- ============================================================
-- 9. The pit screen (0080) and the portal pages (0082)
-- ============================================================
-- The pit screen only gets how many problems are open, because people walking by can read it.
create or replace function public.sct_pit(p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token);
begin
  if who is null then return null; end if;
  return jsonb_build_object('who', who, 'problems', (select count(*) from public.sct_problems where status = 'open'),
    'can', jsonb_build_object('crew', public.sct_crew_can(p_token, 'pit_view'), 'batteries', public.sct_pit_edits(p_token)), 'day', (select public.sct_day(id) from public.sct_events where active),
    'batteries', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.label, 'status', b.status, 'note', b.note) order by length(b.label), b.label), '[]') from public.sct_batteries b where b.removed_at is null),
    'uses', (select coalesce(jsonb_agg(jsonb_build_object('event', u.event_id, 'eventName', u.name, 'match', u.match_key, 'battery', u.battery_id, 'before', u.volts_before, 'after', u.volts_after,
        'trouble', to_jsonb(u.trouble), 'note', u.note, 'by', u.by_name, 'at', u.updated_at) order by u.updated_at desc), '[]')
      from (select x.*, e.name from public.sct_battery_uses x join public.sct_events e on e.id = x.event_id join public.sct_batteries b on b.id = x.battery_id and b.removed_at is null order by x.updated_at desc limit 500) u));
end $$;

create or replace function public.sct_pit_battery(p_token text, p_id uuid, p_label text, p_status text, p_note text, p_remove boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.sct_pit_edits(p_token) then raise exception 'You don''t have permission to do that.'; end if;
  if p_id is null then
    insert into public.sct_batteries (label, status, note) values (trim(p_label), p_status, nullif(trim(p_note), ''));
  else
    update public.sct_batteries set label = trim(p_label), status = p_status, note = nullif(trim(p_note), ''), removed_at = case when p_remove then now() end where id = p_id;
  end if;
exception when unique_violation then raise exception 'There''s already a battery called that.';
end $$;

create or replace function public.sct_pit_use(p_token text, p_event uuid, p_match text, p_battery uuid, p_before numeric, p_after numeric, p_trouble text[], p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare who text := public.sct_pit_who(p_token);
begin
  if who is null or not public.sct_pit_edits(p_token) then raise exception 'You don''t have permission to do that.'; end if;
  if p_battery is null then delete from public.sct_battery_uses where event_id = p_event and match_key = p_match; return; end if;
  insert into public.sct_battery_uses (event_id, match_key, battery_id, volts_before, volts_after, trouble, note, by_name)
  values (p_event, p_match, p_battery, p_before, p_after, coalesce(p_trouble, '{}'), nullif(trim(p_note), ''), who)
  on conflict (event_id, match_key) do update set battery_id = excluded.battery_id, volts_before = excluded.volts_before, volts_after = excluded.volts_after,
    trouble = excluded.trouble, note = excluded.note, by_name = excluded.by_name, updated_at = now();
end $$;

create or replace function public.sct_boot()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can('open_app') then return null; end if;
  return jsonb_build_object(
    'perms', (select coalesce(jsonb_agg(key order by sort), '[]') from public.sct_perms where public.sct_can(key)),
    'reports', case when public.sct_can('pit_approve') then (select count(*) from public.sct_problems where status = 'waiting') else 0 end,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'code', e.code, 'starts', e.starts_on, 'ends', e.ends_on, 'pack', e.pack_id, 'active', e.active,
        'teams', (select count(*) from public.sct_teams t where t.event_id = e.id), 'matches', (select count(*) from public.sct_matches m where m.event_id = e.id),
        'entries', (select count(*) from public.sct_entries x where x.event_id = e.id and x.removed_at is null)) order by e.active desc, e.starts_on desc nulls last, e.created_at desc), '[]') from public.sct_events e),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'season', k.season, 'version', k.version, 'updated', k.updated_at,
        'changed', k.version = 0 or k.draft is distinct from (select v.data from public.sct_pack_versions v where v.pack_id = k.id and v.version = k.version)) order by k.season desc, k.name), '[]') from public.sct_packs k),
    'devices', case when public.sct_can('tablets') then (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'paired', d.token_hash is not null, 'seen', d.last_seen_at, 'pit', d.pit, 'crew', d.crew,
        'code', case when d.pair_expires > now() then d.pair_code end) order by d.name), '[]') from public.sct_devices d where d.revoked_at is null) end);
end $$;

-- ============================================================
-- 10. Settings (0097)
-- ============================================================
create or replace function public.settings_scope()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'calendar',      array(select w from unnest(array['manage_permissions','manage_categories','manage_groups']) w
                            where public.has_cal_perm(w) and exists (select 1 from public.calendar_user_permissions u where u.user_id = auth.uid() and u.permission = w)),
    'sponsors',      array(select w from unnest(array['settings','manage_permissions']) w where public.funding_can(w)),
    'inventory',     array(select w from unnest(array['settings','manage_categories','manage_locations','delete_parts','manage_permissions']) w where public.inv_can(w)),
    'attendance',    array(select w from unnest(array['settings','manage_permissions','hide_board','use']) w where public.att_can(w)),
    'events',        array(select w from unnest(array['settings','manage_permissions']) w where public.evt_can(w)),
    'scouting',      array(select w from unnest(array['pit_setup','give_drive_badge','manage_permissions']) w where public.sct_can(w)),
    'documentation', array(select w from unnest(array['folders','manage_permissions']) w where public.doc_can(w)),
    'training',      array(select w from unnest(array['settings','manage_areas','manage_permissions','take']) w where public.trn_can(w)),
    'tasks',         array(select w from unnest(array['settings','manage_permissions']) w where public.tsk_can(w)),
    'purchases',     array(select w from unnest(array['settings','grant_access','manage_permissions']) w where public.pur_can(w)),
    'finances',      array(select w from unnest(array['settings','manage_budget','grant_access','manage_permissions']) w where public.fin_can(w)),
    'dashboard',     array(select w from unnest(array['manage_permissions']) w where public.dash_can(w))
  );
$$;

create or replace function public.settings_person(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  a record;
  v_rows jsonb;
  -- "Student leaders and selected students only" in Purchases: plain students' Submit is off whatever the grid says.
  v_limited boolean;
  allowed boolean;
  res jsonb := '{}'::jsonb;
begin
  select * into p from public.profiles where id = p_user and status <> 'disabled';
  if not found then return null; end if;

  v_limited := public.funding_role_key(p) = 'student' and coalesce((select submit_mode from public.pur_settings limit 1) = 'selected', false);

  if public.has_cal_perm('manage_permissions')
     and exists (select 1 from public.calendar_user_permissions u where u.user_id = auth.uid() and u.permission = 'manage_permissions') then
    select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'description', c.description, 'grp', 'working', 'role', null,
        'allow', exists (select 1 from public.calendar_user_permissions u where u.user_id = p_user and u.permission = c.key), 'expires_on', null) order by c.sort)
      into v_rows from public.calendar_permissions c;
    res := res || jsonb_build_object('calendar', coalesce(v_rows, '[]'::jsonb));
  end if;

  for a in select * from (values
      ('sponsors','funding','funding_role_key'), ('inventory','inv','funding_role_key'), ('attendance','att','funding_role_key'),
      ('events','evt','evt_role_key'), ('scouting','sct','evt_role_key'), ('documentation','doc','evt_role_key'),
      ('training','trn','funding_role_key'), ('tasks','tsk','evt_role_key'), ('purchases','pur','funding_role_key'), ('finances','fin','funding_role_key'),
      ('dashboard','dash','evt_role_key')
    ) v(app, pre, rolefn)
  loop
    execute format('select public.%I(''manage_permissions'')', a.pre || '_can') into allowed;
    continue when not coalesce(allowed, false);
    execute format($q$
      select jsonb_agg(jsonb_build_object('key', d.key, 'label', d.label, 'description', d.description, 'grp', d.grp,
          'role', exists (select 1 from public.%1$I r where (r.role_key = public.%2$I($1) or ($3 and r.role_key = 'drive_team')) and r.perm = d.key) and not ($2 and d.key = 'submit'),
          'allow', o.allow, 'expires_on', o.expires_on) order by d.sort)
        from public.%3$I d
        left join public.%4$I o on o.user_id = $1.id and o.perm = d.key and (o.expires_on is null or o.expires_on >= current_date)
    $q$, a.pre || '_role_defaults', a.rolefn, a.pre || '_perms', a.pre || '_perm_overrides') into v_rows using p, v_limited and a.app = 'purchases', a.app = 'scouting' and p.is_drive_team;
    res := res || jsonb_build_object(a.app, coalesce(v_rows, '[]'::jsonb));
  end loop;
  return res;
end $$;

-- ============================================================
-- 11. The app's icon (0101), live updates, and who may call what
-- ============================================================
do $$ begin
  if to_regclass('public.app_icons') is not null then
    alter table public.app_icons drop constraint if exists app_icons_app_check;
    alter table public.app_icons add constraint app_icons_app_check check (app in ('tab', 'site', 'kiosk', 'pit', 'crew', 'tasks-tv', 'team-tv'));
  end if;
end $$;

-- Its own ping, so ticking the checklist doesn't make every open Competition page load again.
create or replace function public.sct_crew_ping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'crew', 'scouting', false);
  exception when others then null;
  end;
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['sct_problems','sct_problem_notes','sct_crew_items','sct_crew_ticks','sct_crew_settings'] loop
    execute format('drop trigger if exists crew_ping on public.%I', t);
    execute format('create trigger crew_ping after insert or update or delete on public.%I for each statement execute function public.sct_crew_ping()', t);
  end loop;
end $$;

do $$
declare f record;
  member_fns text[] := array['sct_boot','sct_file_ok','sct_crew_boards','sct_problem_task','sct_find_parts','sct_crew_setup_get','sct_crew_setup','sct_drive_set','sct_pit_crew','sct_crew_waiting'];
  open_fns text[] := array['sct_crew','sct_crew_send','sct_pit','sct_pit_battery','sct_pit_use'];   -- paired screens have no sign-in; these check the token
  closed_fns text[] := array['sct_has','sct_badge_log','sct_crew_can','sct_pit_edits','sct_crew_name','sct_problem_json','sct_crew_op','sct_crew_ping'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any (member_fns || open_fns || closed_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
    if f.proname = any (open_fns) then execute format('grant execute on function %s to anon, authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
