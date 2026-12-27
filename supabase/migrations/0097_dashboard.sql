-- My Dashboard and the Team Dashboard (portal /portal/dashboard).
-- See design_Docs/Dashboard Design.md and DASHBOARD-SETUP.md. Run after 0096. Safe to run more than once.
-- If 0085 or 0092 is ever run again, run this file again after it (it adds Dashboard to their functions).
--
-- A page's layout is one JSON value in dash_pages: one row per member, plus one row with no owner for the team.
-- dash_src() is the one place that reads other apps for a widget. It checks that app's own permission first and
-- answers null when the person can't open the app, so a shared layout never shows someone more than they can already see.
-- Tables are closed to the browser; everything goes through the functions below.

do $$
begin
  if to_regprocedure('public.settings_history(jsonb)') is null or to_regclass('public.sct_batteries') is null
     or to_regprocedure('public.tsk_untick(uuid)') is null or to_regprocedure('public.doc_inbox_count()') is null then
    raise exception 'Run the migrations up to 0096 first.';
  end if;
end $$;

-- ============================================================
-- 1. Permissions (same shape as the other apps)
-- ============================================================
create table if not exists public.dash_perms (
  key text primary key,
  label text not null,
  description text not null,
  grp text not null check (grp in ('seeing','working','running')),
  sort int not null default 0
);
insert into public.dash_perms (key, label, description, grp, sort) values
  ('view_team',          'See the Team Dashboard',  'Open the Team tab next to My Dashboard', 'seeing', 10),
  ('share',              'Share widgets',           'Put a widget they made in everyone''s list', 'working', 20),
  ('edit_team',          'Edit the Team Dashboard', 'Change and publish the team page, run its timers, and send its alerts', 'running', 30),
  ('manage_permissions', 'Permissions',             'Edit this permission grid and per-person overrides', 'running', 40)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

create table if not exists public.dash_role_defaults (
  role_key text not null check (role_key in ('student','student_leader','team_captain','mentor','mentor_business','parent','lead','lead_finance','team_admin')),
  perm text not null references public.dash_perms(key) on delete cascade,
  primary key (role_key, perm)
);
do $$
begin
  if not exists (select 1 from public.dash_role_defaults) then
    insert into public.dash_role_defaults (role_key, perm)
    select r, 'view_team' from unnest(array['student','student_leader','team_captain','mentor','mentor_business','parent']) r
    union all select r, 'share' from unnest(array['student','student_leader','team_captain','mentor','mentor_business']) r
    union all select r, 'edit_team' from unnest(array['team_captain','mentor','mentor_business']) r
    union all select r, pp.key from unnest(array['lead','lead_finance','team_admin']) r cross join public.dash_perms pp;
  end if;
end $$;

create table if not exists public.dash_perm_overrides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  perm text not null references public.dash_perms(key) on delete cascade,
  allow boolean not null,
  note text,
  expires_on date,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  primary key (user_id, perm)
);

create or replace function public.dash_has(want text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.allow from public.dash_perm_overrides o
      where o.user_id = p.id and o.perm = want and (o.expires_on is null or o.expires_on >= current_date)),
    exists (select 1 from public.dash_role_defaults d where d.role_key = public.evt_role_key(p) and d.perm = want));
$$;

-- Everyone active has a dashboard of their own, so there's no "open app" here. Editing the team page needs seeing it.
create or replace function public.dash_can(want text, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'lead' and coalesce(p.is_team_admin, false) then true
      when want = 'edit_team' then public.dash_has('view_team', p) and public.dash_has('edit_team', p)
      else public.dash_has(want, p)
    end from public.profiles p where p.id = uid), false);
$$;

create or replace function public.dash_need(want text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.dash_can(want) then raise exception 'You don''t have permission to do that.'; end if;
end $$;

-- ============================================================
-- 2. Tables
-- ============================================================
create table if not exists public.dash_pages (
  id uuid primary key default gen_random_uuid(),
  owner uuid references public.profiles(id) on delete cascade,   -- null = the Team Dashboard
  is_team boolean not null default false,
  layout jsonb,                                                  -- {"items": [...], "keys": [...]}. Null = the starting page for their role
  version int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  lock_by uuid references public.profiles(id) on delete set null,  -- team page: who is editing
  lock_at timestamptz,
  check (is_team = (owner is null))
);
create unique index if not exists dash_pages_owner on public.dash_pages (owner) where owner is not null;
create unique index if not exists dash_pages_team on public.dash_pages (is_team) where is_team;
insert into public.dash_pages (is_team) select true where not exists (select 1 from public.dash_pages where is_team);

-- What the team has seen, newest 20.
create table if not exists public.dash_versions (
  page_id uuid not null references public.dash_pages(id) on delete cascade,
  version int not null,
  layout jsonb not null,
  by uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  primary key (page_id, version)
);

-- What people do ON a widget without editing the page: ticks, running timers, a note's words.
create table if not exists public.dash_state (
  page_id uuid not null references public.dash_pages(id) on delete cascade,
  widget text not null check (length(widget) <= 40),
  key text not null check (length(key) <= 80),
  value jsonb not null,
  by uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now(),
  primary key (page_id, widget, key)
);

create table if not exists public.dash_shared_widgets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  def jsonb not null,
  by uuid references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);

-- One row per alert set on a widget, kept in step with the layout by dash_sync_alerts().
create table if not exists public.dash_alerts (
  page_id uuid not null references public.dash_pages(id) on delete cascade,
  widget text not null,
  block text not null,
  kind text not null check (kind in ('num','count')),
  title text not null,
  src text, op text check (op in ('below','above')), val numeric,         -- num
  at timestamptz, event_id uuid, occ timestamptz,                         -- count
  phone boolean not null default false,
  email boolean not null default false,
  hit boolean not null default false,
  scheduled timestamptz,    -- the time a phone message is already waiting for at ntfy
  gone boolean not null default false,
  primary key (page_id, widget, block)
);

-- Messages waiting to be sent by the website (it has the ntfy and email keys).
create table if not exists public.dash_outbox (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  msg jsonb not null
);

create table if not exists public.dash_prefs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  size_phone text not null default 's' check (size_phone in ('s','m','l')),
  size_wide text not null default 'm' check (size_wide in ('s','m','l')),
  open_first text not null default 'apps' check (open_first in ('apps','dash')),
  sound boolean not null default true
);

alter table public.notification_prefs add column if not exists dash_email boolean not null default true;
alter table public.notification_prefs add column if not exists dash_push boolean not null default true;
alter table public.notification_prefs add column if not exists dash_team boolean not null default true;  -- the Team Dashboard's alerts too

-- ============================================================
-- 3. Reading the apps
-- ============================================================
-- A source is written "kind|part|part". This says which app's permission it needs.
create or replace function public.dash_src_ok(k text, uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare a text := split_part(k, '|', 1); b text := split_part(k, '|', 2);
begin
  if a in ('num','chart') then a := b; end if;
  return case
    when a in ('tasks','boards','help','tasks_due','tasks_late','tasks_open','help_open','tasks_blocked','team_tasks_late',
               'tasks_left','tasks_done','my_tasks_done','tasks_by_board','tasks_by_status') then public.tsk_can('view', uid)
    when a in ('training','training_open','my_training') then public.trn_can('take', uid)
    when a = 'training_done' then public.trn_can('progress', uid)
    when a in ('hours','hours_season','hours_week','my_hours') then public.att_can('use', uid)
    when a in ('team_hours','attendance','subteam_hours','team_hours_week') then public.att_can('metrics', uid)
    when a in ('buys','buys_open') then public.pur_can('open_app', uid)
    when a in ('low','parts_low') then public.inv_can('open_app', uid)
    when a = 'batteries_ready' then public.sct_can('open_app', uid)
    when a in ('money','money_cats','spent_season') then public.fin_can('view_summary', uid)
    when a in ('wait','meet','events','count','deck','on_deck') then exists (select 1 from public.profiles where id = uid and status = 'active')
    else false end;
end $$;

create or replace function public.dash_week()
returns timestamptz language sql stable set search_path = public as $$
  select date_trunc('week', now() at time zone 'America/Chicago') at time zone 'America/Chicago';
$$;

-- The day the season started: Attendance's current season, else August 1 (or the Sponsors setting).
create or replace function public.dash_season_start()
returns date language sql stable security definer set search_path = public as $$
  select coalesce(
    (select starts_on from public.att_seasons where starts_on <= public.tsk_today() and (ends_on is null or ends_on >= public.tsk_today()) order by starts_on desc limit 1),
    make_date(left(public.tsk_season(), 4)::int, coalesce((select season_start_month from public.funding_settings limit 1), 8), 1));
$$;

create or replace function public.dash_hours(uid uuid, since timestamptz)
returns numeric language sql stable security definer set search_path = public as $$
  select round(coalesce(sum(public.att_hours(x, coalesce(s.online_rate, 1))), 0), 1)
    from public.att_sessions x cross join public.att_settings_row() s
   where x.member_id = uid and x.ended_at is not null and x.started_at >= since;
$$;

-- One number. Null when this person can't open the app it comes from.
create or replace function public.dash_num(k text)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); d date := public.tsk_today();
begin
  if not public.dash_src_ok(k, me) then return null; end if;
  case k
    when 'tasks_open', 'tasks_due', 'tasks_late' then
      return (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
               where t.closed_at is null and b.archived_at is null and public.tsk_mine(t.id, me) and public.tsk_sees(b.id)
                 and (k = 'tasks_open' or (k = 'tasks_late' and t.due_on < d) or (k = 'tasks_due' and t.due_on <= d + 6)));
    when 'team_tasks_late', 'tasks_blocked', 'help_open' then
      return (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id
               where t.closed_at is null and b.archived_at is null and public.tsk_sees(b.id)
                 and case k when 'team_tasks_late' then t.due_on < d when 'tasks_blocked' then s.kind = 'blocked' else t.help_at is not null end);
    when 'training_open' then return (select count(*) from public.trn_assigned_to(me) where status <> 'completed');
    when 'hours_season' then return public.dash_hours(me, public.dash_season_start()::timestamp at time zone 'America/Chicago');
    when 'hours_week' then return public.dash_hours(me, public.dash_week());
    when 'team_hours_week' then
      return (select round(coalesce(sum(extract(epoch from x.ended_at - x.started_at) / 3600.0), 0), 1) from public.att_sessions x
               where public.att_counts(x) and x.ended_at is not null and x.started_at >= public.dash_week());
    when 'buys_open' then return (select count(*) from public.pur_requests where requested_by = me and status in ('submitted','approved','ordered'));
    when 'parts_low' then return (select count(*) from public.inv_parts where archived_at is null and low_level <> 'ok');
    when 'batteries_ready' then return (select count(*) from public.sct_batteries where removed_at is null and status = 'ok');
    when 'on_deck' then return (select count(*) from public.att_sessions where ended_at is null);
    when 'spent_season' then
      return (select coalesce(sum(amount), 0) from public.fin_expenses where status = 'paid' and spent_on >= public.dash_season_start());
    else return null;
  end case;
end $$;

-- Numbers that are the same for everyone, so the Team Dashboard can send an alert about them.
create or replace function public.dash_team_num(k text)
returns boolean language sql immutable as $$
  select k in ('team_tasks_late','tasks_blocked','help_open','team_hours_week','parts_low','batteries_ready','on_deck','spent_season');
$$;

-- Numbers over time, or by group, for the graphs: {"x": [labels], "kind": "day|week|month|name", "s": [{"n": name, "v": [...]}]}.
-- p_range is a number of weeks, or "season". p_board picks one Tasks board for tasks_left.
create or replace function public.dash_chart(p_metric text, p_range text, p_board text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid(); tz constant text := 'America/Chicago'; today date := public.tsk_today();
  since date; weekly boolean; rate numeric; brd uuid; res jsonb;
begin
  if not public.dash_src_ok('chart|' || p_metric, me) then return null; end if;
  since := case when p_range = 'season' then greatest(public.dash_season_start(), today - 364)
                else date_trunc('week', today)::date - 7 * (least(greatest(coalesce(nullif(regexp_replace(p_range, '\D', '', 'g'), ''), '8')::int, 1), 52) - 1) end;
  if p_board ~ '^[0-9a-f-]{36}$' then brd := p_board::uuid; end if;

  if p_metric in ('my_hours','team_hours','tasks_done','my_tasks_done','training_done','my_training') then
    select online_rate into rate from public.att_settings_row();
    with w as (select g::date as wk from generate_series(date_trunc('week', since), date_trunc('week', today), interval '7 days') g),
    raw as (
      select date_trunc('week', x.started_at at time zone tz)::date as wk,
             case when p_metric = 'my_hours' then public.att_hours(x, coalesce(rate, 1)) else extract(epoch from x.ended_at - x.started_at) / 3600.0 end as v
        from public.att_sessions x
       where p_metric in ('my_hours','team_hours') and x.ended_at is not null and x.started_at >= since - 7 and public.att_counts(x)
         and (p_metric = 'team_hours' or x.member_id = me)
      union all
      select date_trunc('week', t.closed_at at time zone tz)::date, 1 from public.tsk_tasks t
       where p_metric in ('tasks_done','my_tasks_done') and t.closed_at >= since - 7 and (p_metric = 'tasks_done' or public.tsk_mine(t.id, me)) and public.tsk_sees(t.board_id)
      union all
      select date_trunc('week', r.completed_at at time zone tz)::date, 1 from public.trn_progress r
       where p_metric in ('training_done','my_training') and r.status = 'completed' and r.completed_at >= since - 7 and (p_metric = 'training_done' or r.member_id = me)),
    j as (select w.wk, round(coalesce(sum(raw.v), 0), 1) as v from w left join raw on raw.wk = w.wk group by w.wk)
    select jsonb_build_object('kind', 'week', 'x', jsonb_agg(wk order by wk), 's', jsonb_build_array(jsonb_build_object('n',
        case when p_metric like '%hours' then 'Hours' when p_metric like '%tasks_done' then 'Tasks finished' else 'Modules finished' end, 'v', jsonb_agg(v order by wk)))) into res from j;

  elsif p_metric = 'attendance' then
    select jsonb_build_object('kind', 'day', 'x', coalesce(jsonb_agg(d order by d), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'People', 'v', coalesce(jsonb_agg(n order by d), '[]')))) into res
      from (select (x.started_at at time zone tz)::date d, count(distinct x.member_id) n from public.att_sessions x
             where x.kind = 'meeting' and not x.excluded and x.started_at >= since::timestamp at time zone tz group by 1) q;

  elsif p_metric = 'subteam_hours' then
    select jsonb_build_object('kind', 'name', 'x', coalesce(jsonb_agg(st order by h desc), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'Hours', 'v', coalesce(jsonb_agg(h order by h desc), '[]')))) into res
      from (select st, round(sum(extract(epoch from x.ended_at - x.started_at) / 3600.0), 1) h
              from public.att_sessions x join public.profiles p on p.id = x.member_id cross join lateral unnest(p.subteams) st
             where public.att_counts(x) and x.ended_at is not null and x.started_at >= since::timestamp at time zone tz group by st order by 2 desc limit 10) q;

  elsif p_metric = 'tasks_left' then
    weekly := today - since > 62;
    with t as (
      select (k.created_at at time zone tz)::date c, (k.closed_at at time zone tz)::date e from public.tsk_tasks k join public.tsk_statuses s on s.id = k.status_id join public.tsk_boards b on b.id = k.board_id
       where s.kind <> 'idea' and case when brd is null then b.archived_at is null
         else k.board_id = brd or (b.id <> brd and exists (select 1 from public.tsk_boards q where q.id = brd and q.kind = 'project') and k.id in (select public.tsk_linked(brd))) end
         and public.tsk_sees(b.id)),
    days as (select g::date d from generate_series(since, today, case when weekly then interval '7 days' else interval '1 day' end) g union select today)
    select jsonb_build_object('kind', 'day', 'x', jsonb_agg(d order by d), 's', jsonb_build_array(jsonb_build_object('n', 'Open tasks', 'v', jsonb_agg(n order by d)))) into res
      from (select d, (select count(*) from t where c <= d and (e is null or e > d)) n from days) q;

  elsif p_metric = 'tasks_by_board' then
    select jsonb_build_object('kind', 'name', 'x', coalesce(jsonb_agg(name order by n desc, name), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'Open tasks', 'v', coalesce(jsonb_agg(n order by n desc, name), '[]')))) into res
      from (select b.name, count(*) n from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id join public.tsk_statuses s on s.id = t.status_id
             where t.closed_at is null and s.kind <> 'idea' and b.archived_at is null and public.tsk_sees(b.id) group by b.id, b.name order by 2 desc limit 10) q;

  elsif p_metric = 'tasks_by_status' then
    select jsonb_build_object('kind', 'name', 'x', coalesce(jsonb_agg(name order by sort, name), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'Tasks', 'v', coalesce(jsonb_agg(n order by sort, name), '[]')))) into res
      from (select s.name, s.sort, (select count(*) from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id
               where t.status_id = s.id and b.archived_at is null and public.tsk_sees(b.id) and (brd is null or b.id = brd)) n from public.tsk_statuses s where s.kind not in ('done','idea')) q;

  elsif p_metric = 'money' then
    with m as (select g::date mo from generate_series(date_trunc('month', since), date_trunc('month', today), interval '1 month') g)
    select jsonb_build_object('kind', 'month', 'x', jsonb_agg(mo order by mo), 's', jsonb_build_array(
        jsonb_build_object('n', 'Money in', 'v', jsonb_agg(i order by mo)), jsonb_build_object('n', 'Spent', 'v', jsonb_agg(o order by mo)))) into res
      from (select mo, (select coalesce(sum(amount), 0) from public.fin_income where received_on >= mo and received_on < mo + interval '1 month') i,
                   (select coalesce(sum(amount), 0) from public.fin_expenses where status = 'paid' and spent_on >= mo and spent_on < mo + interval '1 month') o from m) q;

  elsif p_metric = 'money_cats' then
    with c as (select coalesce(k.label, 'No category') n, sum(e.amount) v, row_number() over (order by sum(e.amount) desc) r
                 from public.fin_expenses e left join public.fin_categories k on k.id = e.category_id where e.status = 'paid' and e.spent_on >= since group by 1),
    g as (select case when r <= 7 then n else 'Other' end n, sum(v) v, min(r) r from c group by 1)
    select jsonb_build_object('kind', 'name', 'x', coalesce(jsonb_agg(n order by r), '[]'), 's', jsonb_build_array(jsonb_build_object('n', 'Spent', 'v', coalesce(jsonb_agg(v order by r), '[]')))) into res from g;
  end if;
  return res;
end $$;

-- "Waiting on you": what the red badges on the app tiles count, as one list. l = how pressing (2 late, 1 waiting, 0 whenever).
-- Each app is read on its own, so one that isn't set up yet doesn't empty the list.
create or replace function public.dash_wait()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid(); d date := public.tsk_today(); r jsonb := '[]'; a jsonb; n int; lead boolean := public.is_lead(); adult boolean; fix boolean;
begin
  begin
    if public.tsk_can('view') then
      select coalesce(jsonb_agg(jsonb_build_object('app', 'tasks', 't', t.title, 'd', case when d - t.due_on = 1 then '1 day late' else (d - t.due_on) || ' days late' end,
          'href', '/portal/tasks/t/' || t.number, 'go', 'Open', 'l', 2) order by t.due_on), '[]') into a
        from (select x.* from public.tsk_tasks x join public.tsk_boards b on b.id = x.board_id where x.closed_at is null and x.due_on < d and b.archived_at is null
               and public.tsk_mine(x.id, me) and public.tsk_sees(b.id) order by x.due_on limit 5) t;
      r := r || a;
      select coalesce(jsonb_agg(jsonb_build_object('app', 'tasks', 't', t.title, 'd', 'Ready for you to check', 'href', '/portal/tasks/t/' || t.number, 'go', 'Check', 'l', 1) order by t.status_at), '[]') into a
        from (select x.* from public.tsk_tasks x join public.tsk_statuses s on s.id = x.status_id join public.tsk_boards b on b.id = x.board_id
               where s.kind = 'review' and b.archived_at is null and public.tsk_manages(b.id) and me in (select public.tsk_board_people(b.id)) and not public.tsk_mine(x.id, me) order by x.status_at limit 5) t;
      r := r || a;
    end if;
  exception when others then null; end;
  begin
    if public.trn_can('take') then
      select coalesce(jsonb_agg(jsonb_build_object('app', 'training', 't', q.title, 'd', case when q.due_on < d then 'Was due ' else 'Due ' end || to_char(q.due_on, 'Mon FMDD'), 'href', q.href, 'go', 'Start',
          'l', case when q.due_on < d then 2 else 1 end) order by q.due_on), '[]') into a
        from (select coalesce(m.title, k.title) title, x.due_on, case when m.id is not null then '/portal/training/m/' || m.slug else '/portal/training/t/' || k.slug end href
                from public.trn_assigned_to(me) x left join public.trn_modules m on m.id = x.module_id left join public.trn_tracks k on k.id = x.track_id
               where x.status <> 'completed' and x.due_on <= d + 3 order by x.due_on limit 5) q;
      r := r || a;
    end if;
    if public.trn_can('signoff') then
      select count(*) into n from public.trn_signoff_queue();
      if n > 0 then r := r || jsonb_build_object('app', 'training', 't', case when n = 1 then '1 sign-off' else n || ' sign-offs' end || ' waiting for you', 'd', 'Training', 'href', '/portal/training/signoff', 'go', 'Check', 'l', 1); end if;
    end if;
  exception when others then null; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('app', 'events', 't', 'Food order: ' || e.title, 'd', case when s.orders_close_at is null then s.label else 'Closes ' || to_char(s.orders_close_at at time zone 'America/Chicago', 'Dy, Mon FMDD') end,
        'href', '/portal/events/' || e.id || '#lists', 'go', 'Order', 'l', 1)), '[]') into a
      from public.evt_slots s join public.evt_events e on e.id = s.event_id
     where s.take_orders and s.orders_open_at <= now() and (s.orders_close_at is null or s.orders_close_at > now()) and e.status in ('open','closed')
       and (exists (select 1 from public.evt_signups g where g.event_id = e.id and g.member_id = me and g.status = 'going') or exists (select 1 from public.evt_organizers o where o.event_id = e.id and o.member_id = me))
       and not exists (select 1 from public.evt_orders o where o.slot_id = s.id and o.member_id = me);
    r := r || a;
    select count(*) into n from public.evt_signups g join public.guardian_links l on l.student_id = g.member_id where l.parent_id = me and g.parent_ok = 'pending' and g.status <> 'dropped';
    if n > 0 then r := r || jsonb_build_object('app', 'events', 't', 'Your student needs your OK for ' || case when n = 1 then 'an event' else n || ' events' end, 'd', 'Team Events', 'href', '/portal/events', 'go', 'Open', 'l', 1); end if;
    select count(distinct e.id) into n from public.evt_checkins c join public.evt_events e on e.id = c.event_id
     where c.member_id = me and e.reflection_required and e.status in ('closed','done','open') and not exists (select 1 from public.evt_reflections f where f.event_id = e.id and f.member_id = me);
    if n > 0 then r := r || jsonb_build_object('app', 'events', 't', case when n = 1 then '1 reflection' else n || ' reflections' end || ' to write', 'd', 'Team Events', 'href', '/portal/events', 'go', 'Write', 'l', 1); end if;
    select count(*) into n from public.evt_events e join public.evt_organizers o on o.event_id = e.id where o.member_id = me and e.status in ('open','closed') and e.ends_at < now();
    if n > 0 then r := r || jsonb_build_object('app', 'events', 't', case when n = 1 then '1 event' else n || ' events' end || ' to wrap up', 'd', 'Team Events', 'href', '/portal/events', 'go', 'Open', 'l', 1); end if;
    if public.evt_can('approve_pitches') then
      select count(*) into n from public.evt_events where status = 'pitch';
      if n > 0 then r := r || jsonb_build_object('app', 'events', 't', case when n = 1 then '1 event idea' else n || ' event ideas' end || ' to decide', 'd', 'Team Events', 'href', '/portal/events', 'go', 'Open', 'l', 1); end if;
    end if;
  exception when others then null; end;
  begin
    fix := public.att_can('approve');
    adult := exists (select 1 from public.profiles where id = me and status = 'active' and role in ('mentor','lead'));
    select count(*) into n from public.att_fix_requests f where f.status = 'pending' and f.member_id <> me and f.requested_by is distinct from me and case when f.kind = 'delete' then adult else fix end;
    n := n + public.att_track_pending_count();
    if n > 0 then r := r || jsonb_build_object('app', 'attendance', 't', case when n = 1 then '1 hours request' else n || ' hours requests' end || ' to approve', 'd', 'Attendance', 'href', '/portal/attendance/requests', 'go', 'Open', 'l', 1); end if;
  exception when others then null; end;
  begin
    if public.pur_can('open_app') then
      select approvals + to_order + to_receive + to_pay into n from public.pur_waiting_counts();
      if n > 0 then r := r || jsonb_build_object('app', 'purchases', 't', case when n = 1 then '1 purchase' else n || ' purchases' end || ' waiting on you', 'd', 'Purchases', 'href', '/portal/purchases', 'go', 'Open', 'l', 1); end if;
    end if;
  exception when others then null; end;
  begin
    n := coalesce((public.inv_counts() ->> 'requests')::int, 0);
    if n > 0 then r := r || jsonb_build_object('app', 'inventory', 't', case when n = 1 then '1 part change' else n || ' part changes' end || ' to approve', 'd', 'Inventory', 'href', '/portal/inventory/requests', 'go', 'Check', 'l', 1); end if;
  exception when others then null; end;
  begin
    if public.doc_can('open_app') then
      n := public.doc_inbox_count();
      if n > 0 then r := r || jsonb_build_object('app', 'documentation', 't', case when n = 1 then '1 doc' else n || ' docs' end || ' to sort', 'd', 'Documentation', 'href', '/portal/documentation/inbox', 'go', 'Open', 'l', 0); end if;
    end if;
  exception when others then null; end;
  begin
    if public.has_cal_perm('approve_requests') then
      select count(*) into n from public.calendar_events where status = 'pending';
      if n > 0 then r := r || jsonb_build_object('app', 'calendar', 't', case when n = 1 then '1 event' else n || ' events' end || ' to approve', 'd', 'Team Calendar', 'href', '/portal/calendar/requests', 'go', 'Open', 'l', 1); end if;
    end if;
  exception when others then null; end;
  begin
    if public.funding_can('approve') then
      select (select count(*) from public.funding_items where status = 'suggested' and archived_at is null) + (select count(*) from public.funding_access_requests where status = 'pending')
           + (select count(*) from public.gift_sponsors where status = 'asked') into n;
      if n > 0 then r := r || jsonb_build_object('app', 'sponsors', 't', case when n = 1 then '1 request' else n || ' requests' end || ' to answer', 'd', 'Grants & Sponsors', 'href', '/portal/sponsors', 'go', 'Open', 'l', 1); end if;
    end if;
  exception when others then null; end;
  begin
    if lead then
      select count(*) into n from public.profiles where status = 'pending';
      if n > 0 then r := r || jsonb_build_object('app', 'admin', 't', case when n = 1 then '1 new account' else n || ' new accounts' end || ' to approve', 'd', 'Admin', 'href', '/portal/admin', 'go', 'Open', 'l', 1); end if;
      select count(*) into n from public.recruiting_inquiries where status = 'new';
      if n > 0 then r := r || jsonb_build_object('app', 'recruiting', 't', case when n = 1 then '1 new Join Us form' else n || ' new Join Us forms' end, 'd', 'Recruiting', 'href', '/portal/recruiting', 'go', 'Open', 'l', 0); end if;
    end if;
  exception when others then null; end;
  return (select coalesce(jsonb_agg(e order by (e ->> 'l')::int desc, o), '[]') from jsonb_array_elements(r) with ordinality x(e, o));
end $$;

-- A calendar event this person can see: its name and start now. Moved or cancelled dates of a repeating event count too.
create or replace function public.dash_event_at(p_event uuid, p_occ timestamptz, uid uuid default auth.uid())
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('title', coalesce(x.title, e.title),
           'at', case when e.status <> 'approved' or x.kind = 'cancelled' then null when e.rrule is null then e.starts_at else coalesce(x.starts_at, p_occ) end,
           'all_day', e.all_day)
    from public.calendar_events e
    left join public.calendar_event_exceptions x on x.event_id = e.id and e.rrule is not null and x.original_start = p_occ
   where e.id = p_event and public.cal_can_see_event(e.id, uid);
$$;

-- Calendar events in the next p_days, with what the browser needs to work out repeating ones.
create or replace function public.dash_events(p_days int, p_meetings boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with e as (
    select c.* from public.calendar_events c
     where c.id in (select public.calendar_visible_event_ids(auth.uid(), now() - interval '12 hours', now() + make_interval(days => least(greatest(p_days, 1), 400))))
       and (not p_meetings or (not c.all_day and c.category_id = any ((select meeting_categories from public.att_settings_row())::uuid[])))
     order by (c.rrule is null), c.starts_at limit 300)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'starts_at', starts_at, 'ends_at', ends_at, 'all_day', all_day, 'rrule', rrule, 'location', location, 'description', null, 'notes', null)) from e), '[]'),
    'ex', coalesce((select jsonb_agg(to_jsonb(x)) from public.calendar_event_exceptions x where x.event_id in (select id from e where rrule is not null)
                      and coalesce(x.starts_at, x.original_start) > now() - interval '40 days'), '[]'));
$$;

-- What one widget or block shows. See dash_src_ok for the permission each needs.
create or replace function public.dash_src(k text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); a text := split_part(k, '|', 1); b text := split_part(k, '|', 2); c text := split_part(k, '|', 3); d date := public.tsk_today(); s date;
begin
  if not public.dash_src_ok(k, me) then return null; end if;
  case a
    when 'num' then return to_jsonb(public.dash_num(b));
    when 'chart' then return public.dash_chart(b, c, nullif(split_part(k, '|', 4), ''));
    when 'wait' then return public.dash_wait();
    when 'events' then return public.dash_events(coalesce(nullif(b, '')::int, 45));
    when 'count' then return public.dash_event_at(b::uuid, nullif(c, '')::timestamptz, me);
    when 'tasks' then
      return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'n', q.number, 't', q.title, 'due', q.due_on) order by q.due_on nulls last, q.act desc, q.number), '[]')
        from (select t.id, t.number, t.title, t.due_on, s.kind = 'active' as act from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id join public.tsk_boards b on b.id = t.board_id
               where t.closed_at is null and b.archived_at is null and s.kind in ('ready','active','blocked') and public.tsk_mine(t.id, me) and public.tsk_sees(b.id)
               order by t.due_on nulls last, act desc, t.number limit 25) q);
    when 'training' then
      return (select coalesce(jsonb_agg(jsonb_build_object('t', coalesce(m.title, r.title), 'due', x.due_on, 'started', x.status = 'in_progress', 'must', x.priority = 'required',
                'href', case when m.id is not null then '/portal/training/m/' || m.slug else '/portal/training/t/' || r.slug end) order by x.due_on nulls last, x.created_at), '[]')
        from public.trn_assigned_to(me) x left join public.trn_modules m on m.id = x.module_id left join public.trn_tracks r on r.id = x.track_id where x.status <> 'completed');
    when 'meet' then
      return public.dash_events(21, true) || jsonb_build_object('win', public.att_my_window(), 'use', public.att_can('use'),
        'open', (select jsonb_build_object('at', started_at, 'kind', kind) from public.att_sessions where member_id = me and ended_at is null limit 1),
        'kiosk', (select x.student_kiosk_only from public.att_settings_row() x) and (select role = 'student' from public.profiles where id = me),
        'away', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'event', event_id, 'occ', occurrence_start, 'from', date_from, 'to', date_to, 'kind', kind)), '[]') from public.att_away
                  where member_id = me and (occurrence_start > now() - interval '1 day' or date_to >= d)));
    when 'hours' then
      s := public.dash_season_start();
      return jsonb_build_object('season', public.dash_hours(me, s::timestamp at time zone 'America/Chicago'), 'week', public.dash_hours(me, public.dash_week()), 'since', s);
    when 'buys' then
      return (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (select id, title as t, status, pays, gift, expected_on as due from public.pur_requests
               where requested_by = me and (status in ('draft','submitted','approved','ordered') or updated_at > now() - interval '21 days') and status <> 'cancelled' order by created_at desc limit 12) q);
    when 'boards' then
      return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 't', q.name, 'href', '/portal/tasks/b/' || q.slug, 'color', q.color, 'done', q.done, 'all', q.total) order by q.name), '[]')
        from (select b.id, b.name, b.slug, b.color, count(t.id) filter (where t.closed_at is not null) done, count(t.id) total
                from public.tsk_boards b left join (public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id and s.kind <> 'idea') on t.board_id = b.id
               where b.archived_at is null and b.kind <> 'project' and b.season = public.tsk_season() and public.tsk_sees(b.id) group by b.id) q);
    when 'help' then
      return (select coalesce(jsonb_agg(jsonb_build_object('t', t.title, 'd', b.name, 'note', t.help_note, 'taken', t.help_taken_by is not null, 'href', '/portal/tasks/t/' || t.number) order by t.help_taken_by is not null, t.help_at), '[]')
        from public.tsk_tasks t join public.tsk_boards b on b.id = t.board_id where t.help_at is not null and t.closed_at is null and b.archived_at is null and public.tsk_sees(b.id));
    when 'deck' then return (select coalesce(jsonb_agg(jsonb_build_object('t', short_name, 'at', started_at, 'online', online)), '[]') from public.att_on_deck());
    when 'low' then
      return (select coalesce(jsonb_agg(jsonb_build_object('t', q.name, 'n', q.available, 'unit', q.unit, 'out', q.available <= 0, 'href', '/portal/inventory/p/' || q.code) order by q.available <= 0 desc, q.name), '[]')
        from (select * from public.inv_parts where archived_at is null and low_level <> 'ok' order by available <= 0 desc, name limit 40) q);
    else return null;
  end case;
end $$;

-- Many at once. One that fails (an app that isn't set up) comes back as null instead of failing the page.
create or replace function public.dash_data(p_keys text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k text; r jsonb := '{}'; v jsonb;
begin
  if not public.is_active_member() then return '{}'; end if;
  foreach k in array coalesce(p_keys[1:90], '{}') loop
    if k is null or length(k) > 120 or r ? k then continue; end if;
    begin v := public.dash_src(k); exception when others then v := null; end;
    r := r || jsonb_build_object(k, v);
  end loop;
  return r;
end $$;

-- ============================================================
-- 4. The page
-- ============================================================
create or replace function public.dash_name(uid uuid)
returns text language sql stable security definer set search_path = public as $$ select public.att_display_name(p) from public.profiles p where p.id = uid $$;

-- Opening the page: the layout, what people did on it, and the data for every widget on it.
create or replace function public.dash_load(p_team boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); p public.profiles; g public.dash_pages; keys text[];
begin
  select * into p from public.profiles where id = me and status = 'active';
  if not found then return null; end if;
  if not p_team or public.dash_can('view_team') then
    select * into g from public.dash_pages where case when p_team then is_team else owner = me end;
  end if;
  keys := array(select jsonb_array_elements_text(case when jsonb_typeof(g.layout -> 'keys') = 'array' then g.layout -> 'keys' else '[]' end));
  return jsonb_build_object(
    'now', now(), 'role', public.evt_role_key(p),
    'can', jsonb_build_object('view', public.dash_can('view_team'), 'edit', public.dash_can('edit_team'), 'share', public.dash_can('share')),
    -- which apps' widgets this person can use, for the list to pick from
    'ok', (select jsonb_agg(k) from unnest(array['tasks','training','training_done','hours','team_hours','buys','low','batteries_ready','money']) k where public.dash_src_ok(k, me)),
    'prefs', (select to_jsonb(x) - 'user_id' from public.dash_prefs x where x.user_id = me),
    'phone', exists (select 1 from public.notification_prefs n where n.user_id = me and n.ntfy_enabled and coalesce(n.ntfy_topic, '') <> '' and n.dash_push),
    'page', case when g.id is not null then jsonb_build_object('id', g.id, 'layout', g.layout, 'version', g.version, 'at', g.updated_at, 'by', public.dash_name(g.updated_by),
        'lock', case when g.is_team and g.lock_by is not null and g.lock_at > now() - interval '10 minutes' then jsonb_build_object('me', g.lock_by = me, 'name', public.dash_name(g.lock_by)) end) end,
    'state', (select coalesce(jsonb_agg(jsonb_build_object('w', s.widget, 'k', s.key, 'v', s.value)), '[]') from public.dash_state s where s.page_id = g.id),
    'data', public.dash_data(keys));
end $$;

-- What every saved page has to be. The browser checks links and looks up widget types; this keeps size and shape in bounds.
create or replace function public.dash_check(p jsonb)
returns void language plpgsql immutable as $$
declare i jsonb;
begin
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_typeof(p -> 'keys') is distinct from 'array' then raise exception 'That page can''t be saved. Reload and try again.'; end if;
  if jsonb_array_length(p -> 'items') > 30 then raise exception 'A page holds up to 30 widgets. Remove one first.'; end if;
  if length(p::text) > 120000 then raise exception 'This page has too much on it to save.'; end if;
  for i in select * from jsonb_array_elements(p -> 'items') loop
    if coalesce(i ->> 'id', '') !~ '^[a-z0-9]{1,40}$' or coalesce(i ->> 'type', '') !~ '^[a-z]{1,20}$' then raise exception 'That page can''t be saved. Reload and try again.'; end if;
    if jsonb_typeof(i -> 'cfg' -> 'blocks') = 'array' and jsonb_array_length(i -> 'cfg' -> 'blocks') > 8 then raise exception 'A widget holds up to 8 blocks.'; end if;
  end loop;
  if (select count(distinct x ->> 'id') from jsonb_array_elements(p -> 'items') x) <> jsonb_array_length(p -> 'items') then raise exception 'That page can''t be saved. Reload and try again.'; end if;
end $$;

create or replace function public.dash_time(p text)
returns timestamptz language plpgsql stable as $$ begin return nullif(p, '')::timestamptz; exception when others then return null; end $$;

-- Keeps dash_alerts the same as the alerts set in the layout. A changed alert starts over.
create or replace function public.dash_sync_alerts(p_page uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; i jsonb; b jsonb; seen text[] := '{}'; al jsonb; ttl text; wid text;
begin
  select * into g from public.dash_pages where id = p_page;
  create temp table if not exists dash_new (widget text, block text, kind text, title text, src text, op text, val numeric, at timestamptz, event_id uuid, occ timestamptz, phone boolean, email boolean) on commit drop;
  delete from dash_new where true;
  for i in select * from jsonb_array_elements(coalesce(g.layout -> 'items', '[]')) loop
    wid := i ->> 'id'; ttl := left(coalesce(nullif(trim(i -> 'cfg' ->> 'title'), ''), nullif(trim(i -> 'cfg' ->> 'name'), ''), ''), 80);
    if i ->> 'type' = 'cd' then
      insert into dash_new values (wid, 'cd', 'count', coalesce(nullif(ttl, ''), 'Countdown'), null, null, null, public.dash_time(i -> 'cfg' ->> 'at'),
        case when i -> 'cfg' ->> 'event' ~ '^[0-9a-f-]{36}$' then (i -> 'cfg' ->> 'event')::uuid end, public.dash_time(i -> 'cfg' ->> 'occ'), coalesce((i -> 'cfg' -> 'phone') = 'true', false), coalesce((i -> 'cfg' -> 'email') = 'true', false));
    elsif i ->> 'type' = 'custom' then
      for b in select * from jsonb_array_elements(case when jsonb_typeof(i -> 'cfg' -> 'blocks') = 'array' then i -> 'cfg' -> 'blocks' else '[]' end) loop
        if b ->> 'type' = 'count' then
          insert into dash_new values (wid, 'b' || left(coalesce(b ->> 'id', ''), 38), 'count', coalesce(nullif(left(trim(b ->> 'label'), 80), ''), nullif(ttl, ''), 'Countdown'), null, null, null, public.dash_time(b ->> 'at'),
            case when b ->> 'event' ~ '^[0-9a-f-]{36}$' then (b ->> 'event')::uuid end, public.dash_time(b ->> 'occ'), coalesce((b -> 'phone') = 'true', false), coalesce((b -> 'email') = 'true', false));
        end if;
      end loop;
      al := i -> 'cfg' -> 'alert';
      if jsonb_typeof(al) = 'object' and al ->> 'op' in ('below','above') and al ->> 'val' ~ '^-?\d{1,9}(\.\d{1,3})?$' and (not g.is_team or public.dash_team_num(al ->> 'src')) then
        insert into dash_new values (wid, 'alert', 'num', coalesce(nullif(ttl, ''), 'Dashboard'), left(al ->> 'src', 40), al ->> 'op', (al ->> 'val')::numeric, null, null, null, coalesce((al -> 'phone') = 'true', false), coalesce((al -> 'email') = 'true', false));
      end if;
    end if;
  end loop;
  delete from dash_new where not phone and not email;
  insert into public.dash_alerts as o (page_id, widget, block, kind, title, src, op, val, at, event_id, occ, phone, email)
  select p_page, n.* from (select distinct on (widget, block) * from dash_new) n
  on conflict (page_id, widget, block) do update set
    hit = o.hit and (o.kind, o.src, o.op, o.val, o.at, o.event_id, o.occ) is not distinct from (excluded.kind, excluded.src, excluded.op, excluded.val, excluded.at, excluded.event_id, excluded.occ),
    kind = excluded.kind, title = excluded.title, src = excluded.src, op = excluded.op, val = excluded.val, at = excluded.at, event_id = excluded.event_id, occ = excluded.occ,
    phone = excluded.phone, email = excluded.email, gone = false;
  -- One with a phone message still waiting is kept until that's called off.
  delete from public.dash_alerts a where a.page_id = p_page and not exists (select 1 from dash_new n where n.widget = a.widget and n.block = a.block) and coalesce(a.scheduled, now()) <= now();
  update public.dash_alerts a set gone = true where a.page_id = p_page and not exists (select 1 from dash_new n where n.widget = a.widget and n.block = a.block);
end $$;

-- Ticks and timers of widgets that aren't on the page any more, and a phone message a removed timer had waiting.
create or replace function public.dash_tidy(p_page uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.dash_state;
begin
  for s in delete from public.dash_state d where d.page_id = p_page
      and not exists (select 1 from public.dash_pages g, jsonb_array_elements(g.layout -> 'items') i where g.id = p_page and i ->> 'id' = d.widget) returning * loop
    if public.dash_time(s.value ->> 'end') > now() then perform public.dash_timer_msg(p_page, s.widget, s.key, null, null); end if;
  end loop;
end $$;

-- Saves my page. Returns its id. null puts back the starting page for my role.
create or replace function public.dash_save(p_layout jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_active_member() then raise exception 'Sign in again to save.'; end if;
  if p_layout is not null then perform public.dash_check(p_layout); end if;
  insert into public.dash_pages (owner, layout, version, updated_by) values (auth.uid(), p_layout, 1, auth.uid())
  on conflict (owner) where owner is not null do update set layout = excluded.layout, version = dash_pages.version + 1, updated_at = now(), updated_by = excluded.updated_by
  returning id into v;
  perform public.dash_tidy(v);
  perform public.dash_sync_alerts(v);
  return v;
end $$;

-- Team page: one editor at a time. Someone quiet for 10 minutes can be taken over from. p_off lets go.
create or replace function public.dash_lock(p_off boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; me uuid := auth.uid();
begin
  perform public.dash_need('edit_team');
  select * into g from public.dash_pages where is_team for update;
  if p_off then
    update public.dash_pages set lock_by = null, lock_at = null where id = g.id and lock_by = me;
    return jsonb_build_object('ok', true);
  end if;
  if g.lock_by is not null and g.lock_by <> me and g.lock_at > now() - interval '10 minutes' then
    return jsonb_build_object('ok', false, 'name', public.dash_name(g.lock_by), 'quiet', floor(extract(epoch from now() - g.lock_at) / 60));
  end if;
  update public.dash_pages set lock_by = me, lock_at = now() where id = g.id;
  return jsonb_build_object('ok', true, 'version', g.version);
end $$;

create or replace function public.dash_put_team(p_layout jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; i jsonb; o jsonb; v int; txt text;
begin
  select * into g from public.dash_pages where is_team for update;
  update public.dash_pages set layout = p_layout, version = version + 1, updated_at = now(), updated_by = auth.uid() where id = g.id returning version into v;
  insert into public.dash_versions (page_id, version, layout, by) values (g.id, v, p_layout, auth.uid());
  delete from public.dash_versions where page_id = g.id and version <= v - 20;
  perform public.dash_tidy(g.id);
  perform public.dash_sync_alerts(g.id);
  -- An urgent announcement goes to phones once, when it's first published or its words change.
  for i in select * from jsonb_array_elements(p_layout -> 'items') loop
    txt := left(trim(coalesce(i -> 'cfg' ->> 'text', '')), 1000);
    if i ->> 'type' = 'news' and i -> 'cfg' -> 'urgent' = 'true' and txt <> '' and (public.dash_time(i -> 'cfg' ->> 'until') is null or public.dash_time(i -> 'cfg' ->> 'until') > now()) then
      select x into o from jsonb_array_elements(coalesce(g.layout -> 'items', '[]')) x where x ->> 'id' = i ->> 'id';
      if o is null or o -> 'cfg' -> 'urgent' is distinct from 'true' or trim(coalesce(o -> 'cfg' ->> 'text', '')) <> trim(i -> 'cfg' ->> 'text') then
        insert into public.dash_outbox (msg) values (jsonb_build_object('kind', 'news', 'title', coalesce(nullif(left(trim(i -> 'cfg' ->> 'title'), 80), ''), 'Team announcement'), 'message', txt, 'by', public.dash_name(auth.uid())));
      end if;
      o := null;
    end if;
  end loop;
  return v;
end $$;

create or replace function public.dash_publish(p_layout jsonb, p_base int)
returns int language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; v int;
begin
  perform public.dash_need('edit_team');
  perform public.dash_check(p_layout);
  select * into g from public.dash_pages where is_team for update;
  if g.lock_by is distinct from auth.uid() and g.lock_by is not null and g.lock_at > now() - interval '10 minutes' then raise exception '% is editing now. Your changes weren''t published.', public.dash_name(g.lock_by); end if;
  if g.version <> p_base then raise exception 'Someone published a newer page while you were editing. Discard your changes and start from theirs.'; end if;
  v := public.dash_put_team(p_layout);
  update public.dash_pages set lock_by = null, lock_at = null where id = g.id;
  return v;
end $$;

create or replace function public.dash_history()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('edit_team');
  return (select coalesce(jsonb_agg(jsonb_build_object('v', x.version, 'at', x.at, 'by', public.dash_name(x.by), 'n', jsonb_array_length(x.layout -> 'items'), 'now', x.version = g.version) order by x.version desc), '[]')
            from public.dash_versions x join public.dash_pages g on g.id = x.page_id where g.is_team);
end $$;

-- An old version back in place, as a new version, so nothing is lost.
create or replace function public.dash_restore(p_version int)
returns int language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; l jsonb;
begin
  perform public.dash_need('edit_team');
  select * into g from public.dash_pages where is_team for update;
  if g.lock_by is distinct from auth.uid() and g.lock_by is not null and g.lock_at > now() - interval '10 minutes' then raise exception '% is editing now. Try again when they''re done.', public.dash_name(g.lock_by); end if;
  select layout into l from public.dash_versions where page_id = g.id and version = p_version;
  if l is null then raise exception 'That version isn''t kept any more.'; end if;
  return public.dash_put_team(l);
end $$;

-- For the editor: how many people who see the team page won't get a widget, by role.
create or replace function public.dash_audience(p_keys text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k text; r jsonb := '{}';
begin
  perform public.dash_need('edit_team');
  for k in select distinct unnest(p_keys[1:90]) loop
    r := r || jsonb_build_object(k, (select coalesce(jsonb_object_agg(q.rk, q.n), '{}') from (
      select public.evt_role_key(p) rk, count(*) n from public.profiles p where p.status = 'active' and public.dash_can('view_team', p.id) and not public.dash_src_ok(k, p.id) group by 1) q));
  end loop;
  return r;
end $$;

-- ============================================================
-- 5. Using a widget: ticks, notes, timers
-- ============================================================
-- The same name every time for one timer, so a new phone message replaces the one that's waiting.
create or replace function public.dash_seq(p_page uuid, p_widget text, p_key text)
returns text language sql immutable as $$ select 'dash-' || left(md5(p_page::text || '/' || p_widget || '/' || p_key), 24) $$;

create or replace function public.dash_timer_msg(p_page uuid, p_widget text, p_key text, p_end timestamptz, p_title text)
returns void language sql security definer set search_path = public as $$
  insert into public.dash_outbox (msg) values (jsonb_build_object('kind', 'timer', 'page', p_page, 'seq', public.dash_seq(p_page, p_widget, p_key), 'end', p_end, 'title', p_title));
$$;

-- p_value null clears it; key "c:*" with null clears every tick on the widget.
create or replace function public.dash_state_set(p_team boolean, p_widget text, p_key text, p_value jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare g public.dash_pages; i jsonb; b jsonb; was jsonb; e0 timestamptz; e1 timestamptz; ph boolean; ttl text;
begin
  if not public.is_active_member() then raise exception 'Sign in again.'; end if;
  select * into g from public.dash_pages where case when p_team then is_team else owner = auth.uid() end;
  if g.id is null then raise exception 'Save your page first.'; end if;
  if p_team then perform public.dash_need('view_team'); end if;
  select x into i from jsonb_array_elements(coalesce(g.layout -> 'items', '[]')) x where x ->> 'id' = p_widget;
  if i is null then raise exception 'That widget isn''t on the page any more. Reload.'; end if;
  if p_key !~ '^(c:[a-z0-9*:]{1,60}|t:[a-z0-9]{1,40}|note)$' or length(coalesce(p_value::text, '')) > 5000 then raise exception 'That can''t be saved.'; end if;
  -- On the team page everyone ticks, and only editors run timers. Its notes are part of the page.
  if p_team and p_key like 't:%' then perform public.dash_need('edit_team'); end if;
  if p_team and p_key = 'note' then raise exception 'Press Edit to change this note.'; end if;
  if p_value is not null and (select count(*) from public.dash_state where page_id = g.id) > 1500 then raise exception 'This page has too many ticks saved on it. Clear a checklist first.'; end if;

  if p_key = 'c:*' then
    if p_value is null then delete from public.dash_state where page_id = g.id and widget = p_widget and key like 'c:%'; end if;
    return;
  end if;
  select value into was from public.dash_state where page_id = g.id and widget = p_widget and key = p_key;
  if p_value is null then
    delete from public.dash_state where page_id = g.id and widget = p_widget and key = p_key;
  else
    insert into public.dash_state (page_id, widget, key, value, by) values (g.id, p_widget, p_key, p_value, auth.uid())
    on conflict (page_id, widget, key) do update set value = excluded.value, by = excluded.by, at = now();
  end if;

  if p_key like 't:%' then
    e0 := public.dash_time(was ->> 'end'); e1 := public.dash_time(p_value ->> 'end');
    b := i -> 'cfg';
    if i ->> 'type' = 'custom' then select x into b from jsonb_array_elements(i -> 'cfg' -> 'blocks') x where x ->> 'id' = substr(p_key, 3); end if;
    -- Phones buzz for your own timers unless you turn that off, and for team timers only when the editor asked for it.
    ph := case when p_team then coalesce(b -> 'phone' = 'true', false) else coalesce(b -> 'phone' <> 'false', true) end;
    ttl := coalesce(nullif(left(trim(coalesce(b ->> 'title', b ->> 'label')), 80), ''), nullif(left(trim(i -> 'cfg' ->> 'name'), 80), ''), 'Timer');
    if ph and e1 > now() + interval '10 seconds' and e1 < now() + interval '71 hours' then perform public.dash_timer_msg(g.id, p_widget, p_key, e1, ttl);
    elsif e0 > now() then perform public.dash_timer_msg(g.id, p_widget, p_key, null, null); end if;
  end if;
end $$;

-- Ticks a task off: finished, or sent for a check when its board asks for one. Unticking puts it back.
create or replace function public.dash_task_tick(p_task uuid, p_on boolean)
returns text language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks; chk boolean;
begin
  if not p_on then perform public.tsk_untick(p_task); return 'open'; end if;
  t := public.tsk_get(p_task);
  chk := t.parent_id is null and public.tsk_first('review') is not null and (select review_required from public.tsk_boards where id = t.board_id)
         and (not public.tsk_runs(t) or (public.tsk_on(p_task) and not public.tsk_is_staff()));
  perform public.tsk_move(p_task, public.tsk_first(case when chk then 'review' else 'done' end));
  return case when chk then 'review' else 'done' end;
end $$;

-- "Can't make it" on Next meeting. Same rows as Attendance's Away page. p_on false takes it back.
create or replace function public.dash_away(p_event uuid, p_occ timestamptz, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.att_can('use') then raise exception 'You can''t use Attendance.'; end if;
  if not public.cal_can_see_event(p_event, auth.uid()) then raise exception 'That event isn''t on your calendar.'; end if;
  if p_on then
    insert into public.att_away (member_id, event_id, occurrence_start, kind) values (auth.uid(), p_event, p_occ, 'away')
    on conflict (member_id, event_id, occurrence_start) where event_id is not null do update set kind = 'away';
  else
    delete from public.att_away where member_id = auth.uid() and event_id = p_event and occurrence_start = p_occ;
  end if;
end $$;

create or replace function public.dash_prefs_save(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_active_member() then raise exception 'Sign in again.'; end if;
  insert into public.dash_prefs (user_id) values (auth.uid()) on conflict do nothing;
  update public.dash_prefs set size_phone = coalesce(p ->> 'size_phone', size_phone), size_wide = coalesce(p ->> 'size_wide', size_wide),
    open_first = coalesce(p ->> 'open_first', open_first), sound = coalesce((p ->> 'sound')::boolean, sound) where user_id = auth.uid();
end $$;

-- ============================================================
-- 6. Shared widgets
-- ============================================================
create or replace function public.dash_shared()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_active_member() then (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'def', s.def, 'by', public.dash_name(s.by), 'mine', s.by = auth.uid() or public.dash_can('edit_team')) order by s.name), '[]')
    from public.dash_shared_widgets s) end;
$$;

create or replace function public.dash_share(p_def jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform public.dash_need('share');
  if jsonb_typeof(p_def -> 'blocks') is distinct from 'array' or jsonb_array_length(p_def -> 'blocks') not between 1 and 8 or length(p_def::text) > 20000 then raise exception 'That widget can''t be shared.'; end if;
  if (select count(*) from public.dash_shared_widgets where by = auth.uid()) >= 20 then raise exception 'You''ve shared 20 widgets already. Take one back first.'; end if;
  insert into public.dash_shared_widgets (name, def, by) values (left(coalesce(nullif(trim(p_def ->> 'name'), ''), 'Widget'), 60), p_def, auth.uid()) returning id into v;
  return v;
end $$;

create or replace function public.dash_unshare(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.dash_shared_widgets where id = p_id and (by = auth.uid() or public.dash_can('edit_team'));
  if not found then raise exception 'Only the person who shared it, or someone who edits the team page, can take it back.'; end if;
end $$;

-- ============================================================
-- 7. What the website sends (service role only)
-- ============================================================
create or replace function public.dash_as(uid uuid)
returns void language sql set search_path = public as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', uid::text, true);
$$;

-- Who gets something from this page: its owner, or for the team page everyone who sees it and kept its alerts on.
create or replace function public.dash_to(g public.dash_pages, p_src text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(p.id), '[]') from public.profiles p
   where p.status = 'active' and case when g.is_team
     then public.dash_can('view_team', p.id) and coalesce((select n.dash_team from public.notification_prefs n where n.user_id = p.id), true) and (p_src is null or public.dash_src_ok(p_src, p.id))
     else p.id = g.owner end;
$$;

-- Everything to send now, already marked as sent: [{to, title, message, at, seq, cancel, phone, email}].
-- p_numbers: also check the number alerts (the background job does).
create or replace function public.dash_alert_batch(p_numbers boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o record; a record; g public.dash_pages; r jsonb := '[]'; m jsonb; ev jsonb; t timestamptz; v numeric; bad boolean;
  was text := coalesce(current_setting('request.jwt.claims', true), ''); was_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  perform pg_advisory_xact_lock(9181097);   -- one run at a time, so nothing is sent twice
  for o in with d as (delete from public.dash_outbox where id in (select id from public.dash_outbox order by id limit 200) returning *) select * from d order by id loop
    m := o.msg;
    if m ->> 'kind' = 'news' then
      select * into g from public.dash_pages where is_team;
      r := r || jsonb_build_object('to', public.dash_to(g), 'title', m ->> 'title', 'message', (m ->> 'message') || E'\n' || coalesce(m ->> 'by', ''), 'phone', true, 'email', true, 'urgent', true);
    else
      select * into g from public.dash_pages where id = (m ->> 'page')::uuid;
      continue when g.id is null;
      t := (m ->> 'end')::timestamptz;
      if t is null then r := r || jsonb_build_object('to', public.dash_to(g), 'seq', m ->> 'seq', 'cancel', true, 'phone', true);
      elsif t > now() then r := r || jsonb_build_object('to', public.dash_to(g), 'seq', m ->> 'seq', 'at', t, 'title', 'Time''s up: ' || (m ->> 'title'), 'message', case when g.is_team then 'Team Dashboard timer' else 'Your dashboard timer' end, 'phone', true, 'team', g.is_team); end if;
    end if;
  end loop;

  for a in select * from public.dash_alerts where kind = 'count' loop
    select * into g from public.dash_pages where id = a.page_id;
    t := a.at;
    if a.event_id is not null then
      ev := public.dash_event_at(a.event_id, a.occ, coalesce(g.owner, g.updated_by));
      if ev is not null then t := (ev ->> 'at')::timestamptz; end if;
    end if;
    if a.gone or t is null or not a.phone or t > now() + interval '70 hours' then
      if a.scheduled > now() then r := r || jsonb_build_object('to', public.dash_to(g), 'seq', public.dash_seq(a.page_id, a.widget, a.block), 'cancel', true, 'phone', true); end if;
      if a.gone then delete from public.dash_alerts where page_id = a.page_id and widget = a.widget and block = a.block; continue; end if;
      if a.scheduled > now() then update public.dash_alerts set scheduled = null where page_id = a.page_id and widget = a.widget and block = a.block; end if;
    elsif a.scheduled is distinct from t and t > now() - interval '2 hours' then
      r := r || jsonb_build_object('to', public.dash_to(g), 'seq', public.dash_seq(a.page_id, a.widget, a.block), 'at', case when t > now() + interval '10 seconds' then t end,
        'title', a.title, 'message', 'Your countdown is done.', 'phone', true, 'team', g.is_team);
      update public.dash_alerts set scheduled = t where page_id = a.page_id and widget = a.widget and block = a.block;
    end if;
    if a.email and t <= now() and t > now() - interval '1 day' and not a.hit then
      r := r || jsonb_build_object('to', public.dash_to(g), 'title', a.title, 'message', 'Your countdown is done.', 'email', true, 'team', g.is_team);
      update public.dash_alerts set hit = true where page_id = a.page_id and widget = a.widget and block = a.block;
    elsif a.hit and t > now() then
      update public.dash_alerts set hit = false where page_id = a.page_id and widget = a.widget and block = a.block;
    end if;
  end loop;

  if p_numbers then
    for a in select * from public.dash_alerts where kind = 'num' and not gone loop
      select * into g from public.dash_pages where id = a.page_id;
      perform public.dash_as(coalesce(g.owner, g.updated_by));
      begin v := public.dash_num(a.src); exception when others then v := null; end;
      continue when v is null;
      bad := case a.op when 'below' then v < a.val else v > a.val end;
      if bad and not a.hit then
        r := r || jsonb_build_object('to', public.dash_to(g, 'num|' || a.src), 'title', a.title, 'src', a.src, 'op', a.op, 'val', a.val, 'now', v, 'phone', a.phone, 'email', a.email, 'team', g.is_team);
      end if;
      if bad <> a.hit then update public.dash_alerts set hit = bad where page_id = a.page_id and widget = a.widget and block = a.block; end if;
    end loop;
    perform set_config('request.jwt.claims', was, true), set_config('request.jwt.claim.sub', was_sub, true);
  end if;
  return r;
end $$;

-- Tells open Team Dashboards that something changed, so a shared timer starts on every screen together. No data in it.
create or replace function public.dash_ping()
returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if tg_table_name = 'dash_pages' then v := new.id; elsif tg_op = 'DELETE' then v := old.page_id; else v := new.page_id; end if;
  if exists (select 1 from public.dash_pages where id = v and is_team) then
    begin perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'changed', 'dashboard', false); exception when others then null; end;
  end if;
  return null;
end $$;
drop trigger if exists dash_ping on public.dash_state;
create trigger dash_ping after insert or update or delete on public.dash_state for each row execute function public.dash_ping();
drop trigger if exists dash_ping on public.dash_pages;
create trigger dash_ping after update of version on public.dash_pages for each row execute function public.dash_ping();

-- ============================================================
-- 8. Who may read and call what
-- ============================================================
do $$
declare t text; f record;
  member_fns text[] := array['dash_can','dash_load','dash_data','dash_save','dash_lock','dash_publish','dash_history','dash_restore','dash_audience','dash_state_set','dash_task_tick','dash_away','dash_prefs_save','dash_shared','dash_share','dash_unshare'];
begin
  foreach t in array array['dash_perms','dash_role_defaults','dash_perm_overrides','dash_pages','dash_versions','dash_state','dash_shared_widgets','dash_alerts','dash_outbox','dash_prefs'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  revoke all on public.dash_pages, public.dash_versions, public.dash_state, public.dash_shared_widgets, public.dash_alerts, public.dash_outbox, public.dash_prefs from anon, authenticated;
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'dash\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- Settings and the sign-in page read your own choices.
grant select on public.dash_prefs to authenticated;
drop policy if exists "read own prefs" on public.dash_prefs;
create policy "read own prefs" on public.dash_prefs for select using (user_id = auth.uid());
drop policy if exists "read perms" on public.dash_perms;
create policy "read perms" on public.dash_perms for select using (public.is_active_member());
drop policy if exists "read role defaults" on public.dash_role_defaults;
create policy "read role defaults" on public.dash_role_defaults for select using (public.is_active_member());
drop policy if exists "edit role defaults" on public.dash_role_defaults;
create policy "edit role defaults" on public.dash_role_defaults for all
  using (public.dash_can('manage_permissions') and role_key <> 'team_admin') with check (public.dash_can('manage_permissions') and role_key <> 'team_admin');
drop policy if exists "read overrides" on public.dash_perm_overrides;
create policy "read overrides" on public.dash_perm_overrides for select using (user_id = auth.uid() or public.dash_can('manage_permissions'));
drop policy if exists "edit overrides" on public.dash_perm_overrides;
create policy "edit overrides" on public.dash_perm_overrides for all
  using (public.dash_can('manage_permissions')) with check (public.dash_can('manage_permissions'));

-- ============================================================
-- 9. Settings: Dashboard joins the other apps (the rest is as in 0085 and 0092)
-- ============================================================
drop trigger if exists perm_log on public.dash_role_defaults;
create trigger perm_log after insert or delete on public.dash_role_defaults for each row execute function public.perm_log_role('dashboard');
drop trigger if exists perm_log on public.dash_perm_overrides;
create trigger perm_log after insert or update or delete on public.dash_perm_overrides for each row execute function public.perm_log_person('dashboard');

create or replace function public.settings_scope()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'calendar',      array(select w from unnest(array['manage_permissions','manage_categories','manage_groups']) w
                            where public.has_cal_perm(w) and exists (select 1 from public.calendar_user_permissions u where u.user_id = auth.uid() and u.permission = w)),
    'sponsors',      array(select w from unnest(array['settings','manage_permissions']) w where public.funding_can(w)),
    'inventory',     array(select w from unnest(array['settings','manage_categories','manage_locations','delete_parts','manage_permissions']) w where public.inv_can(w)),
    'attendance',    array(select w from unnest(array['settings','manage_permissions','hide_board','use']) w where public.att_can(w)),
    'events',        array(select w from unnest(array['settings','manage_permissions']) w where public.evt_can(w)),
    'scouting',      array(select w from unnest(array['manage_permissions']) w where public.sct_can(w)),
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
          'role', exists (select 1 from public.%1$I r where r.role_key = public.%2$I($1) and r.perm = d.key) and not ($2 and d.key = 'submit'),
          'allow', o.allow, 'expires_on', o.expires_on) order by d.sort)
        from public.%3$I d
        left join public.%4$I o on o.user_id = $1.id and o.perm = d.key and (o.expires_on is null or o.expires_on >= current_date)
    $q$, a.pre || '_role_defaults', a.rolefn, a.pre || '_perms', a.pre || '_perm_overrides') into v_rows using p, v_limited and a.app = 'purchases';
    res := res || jsonb_build_object(a.app, coalesce(v_rows, '[]'::jsonb));
  end loop;
  return res;
end $$;

create or replace function public.settings_history(p jsonb default '{}'::jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  with scope as (select public.settings_scope() s),
  apps as (
    select e.key app from scope, jsonb_each(scope.s) e where e.value ? 'manage_permissions'
    union all select 'profile' where public.is_lead()
  ),
  labels as (
    select 'calendar' app, key, label from public.calendar_permissions
    union all select 'sponsors', key, label from public.funding_perms
    union all select 'inventory', key, label from public.inv_perms
    union all select 'attendance', key, label from public.att_perms
    union all select 'events', key, label from public.evt_perms
    union all select 'scouting', key, label from public.sct_perms
    union all select 'documentation', key, label from public.doc_perms
    union all select 'training', key, label from public.trn_perms
    union all select 'tasks', key, label from public.tsk_perms
    union all select 'purchases', key, label from public.pur_perms
    union all select 'finances', key, label from public.fin_perms
    union all select 'dashboard', key, label from public.dash_perms
  ),
  rows as (
    select l.* from public.perm_log l join apps on apps.app = l.app
     where (p->>'app' is null or l.app = p->>'app')
       and (p->>'user' is null or l.user_id = (p->>'user')::uuid)
       and (p->>'before' is null or l.id < (p->>'before')::bigint)
     order by l.id desc limit 100
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'at', r.at, 'by', coalesce(b.full_name, b.username), 'app', r.app,
      'user_id', r.user_id, 'person', coalesce(u.full_name, u.username), 'role_key', r.role_key, 'perm', r.perm, 'label', coalesce(l.label, r.perm),
      'was', r.was, 'now', r.now, 'until', r.until, 'note', r.note) order by r.id desc), '[]'::jsonb)
    from rows r
    left join public.profiles b on b.id = r.by
    left join public.profiles u on u.id = r.user_id
    left join labels l on l.app = r.app and l.key = r.perm;
$$;

notify pgrst, 'reload schema';
