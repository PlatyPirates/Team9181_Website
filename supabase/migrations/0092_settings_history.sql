-- Settings: who changed which permission (2026-12-26). Run after 0091 (needs 0085). Safe to re-run.
--
-- 1. perm_log: one line per change, written by the database, so it doesn't matter whether the change was made
--    in Settings or in the app itself. Only changes made by a signed-in member are kept, not ones from setup files.
-- 2. settings_history(): the lines the caller may see, which is the apps they manage. Private profile access is for Leads.

create table if not exists public.perm_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by uuid references public.profiles(id) on delete set null,
  app text not null,                                             -- keys in lib/portal-apps.ts, or 'profile' for private profile access
  user_id uuid references public.profiles(id) on delete cascade, -- the person it's for…
  role_key text,                                                 -- …or the role
  perm text not null,
  was text check (was in ('on','off','role')),                   -- null = not known (from before this was kept)
  now text not null check (now in ('on','off','role')),          -- role = same as their role
  until date,
  note text,                                                     -- profile access: which sub-teams
  check ((user_id is null) <> (role_key is null))
);
create index if not exists perm_log_user on public.perm_log (user_id, id desc) where user_id is not null;
create index if not exists perm_log_app on public.perm_log (app, id desc);
-- Read through settings_history() only.
alter table public.perm_log enable row level security;
revoke all on public.perm_log from anon, authenticated;

-- A change undone in the same save leaves no line (the Calendar's "Reset to defaults" clears every box, then ticks some again).
create or replace function public.perm_log_add(p_app text, p_by uuid, p_user uuid, p_role text, p_perm text, p_was text, p_now text, p_until date default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.perm_log;
begin
  if p_by is null then return; end if;
  -- Removing an account removes its permissions too. That isn't a permission change.
  if p_user is not null and not exists (select 1 from public.profiles where id = p_user) then return; end if;
  if p_app <> 'profile' then
    select * into o from public.perm_log l
     where l.at = now() and l.app = p_app and l.perm = p_perm and l.user_id is not distinct from p_user and l.role_key is not distinct from p_role
     order by l.id desc limit 1;
  end if;
  if o.id is null then
    insert into public.perm_log (by, app, user_id, role_key, perm, was, now, until, note)
    values (p_by, p_app, p_user, p_role, p_perm, p_was, p_now, p_until, p_note);
  elsif o.was = p_now and p_until is null then
    delete from public.perm_log where id = o.id;
  else
    update public.perm_log set now = p_now, until = p_until where id = o.id;
  end if;
end $$;

-- One trigger function for every table. The app's key comes in as the trigger's argument.
create or replace function public.perm_log_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform public.perm_log_add(tg_argv[0], auth.uid(), null, old.role_key, old.perm, 'on', 'off');
  else perform public.perm_log_add(tg_argv[0], auth.uid(), null, new.role_key, new.perm, 'off', 'on'); end if;
  return null;
end $$;

create or replace function public.perm_log_person()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_was text := 'role';
begin
  if tg_op <> 'INSERT' then v_was := case when old.allow then 'on' else 'off' end; end if;
  if tg_op = 'DELETE' then
    perform public.perm_log_add(tg_argv[0], auth.uid(), old.user_id, null, old.perm, v_was, 'role');
  elsif tg_op = 'INSERT' or old.allow <> new.allow or old.expires_on is distinct from new.expires_on then
    perform public.perm_log_add(tg_argv[0], coalesce(auth.uid(), new.set_by), new.user_id, null, new.perm, v_was, case when new.allow then 'on' else 'off' end, new.expires_on);
  end if;
  return null;
end $$;

create or replace function public.perm_log_calendar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then perform public.perm_log_add('calendar', auth.uid(), old.user_id, null, old.permission, 'on', 'off');
  else perform public.perm_log_add('calendar', coalesce(auth.uid(), new.granted_by), new.user_id, null, new.permission, 'off', 'on'); end if;
  return null;
end $$;

create or replace function public.perm_log_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.perm_log_add('profile', coalesce(auth.uid(), new.granted_by), new.grantee, null, new.scope, 'off', 'on', new.expires_on, array_to_string(new.subteams, ', '));
  elsif old.revoked_at is null and new.revoked_at is not null then
    perform public.perm_log_add('profile', coalesce(auth.uid(), new.revoked_by), new.grantee, null, new.scope, 'on', 'off', null, array_to_string(new.subteams, ', '));
  end if;
  return null;
end $$;

do $$
declare
  a record;
  v_first boolean := not exists (select 1 from public.perm_log);
begin
  create temp table if not exists perm_old (at timestamptz, by uuid, app text, user_id uuid, perm text, now text, until date, note text) on commit drop;
  for a in select * from (values
      ('sponsors','funding'), ('inventory','inv'), ('attendance','att'), ('events','evt'), ('scouting','sct'),
      ('documentation','doc'), ('training','trn'), ('tasks','tsk'), ('purchases','pur'), ('finances','fin')
    ) v(app, pre)
  loop
    execute format('drop trigger if exists perm_log on public.%I', a.pre || '_role_defaults');
    execute format('create trigger perm_log after insert or delete on public.%I for each row execute function public.perm_log_role(%L)', a.pre || '_role_defaults', a.app);
    execute format('drop trigger if exists perm_log on public.%I', a.pre || '_perm_overrides');
    execute format('create trigger perm_log after insert or update or delete on public.%I for each row execute function public.perm_log_person(%L)', a.pre || '_perm_overrides', a.app);
    execute format('insert into perm_old select set_at, set_by, %L, user_id, perm, case when allow then ''on'' else ''off'' end, expires_on, null from public.%I where set_by is not null', a.app, a.pre || '_perm_overrides');
  end loop;
  drop trigger if exists perm_log on public.calendar_user_permissions;
  create trigger perm_log after insert or delete on public.calendar_user_permissions for each row execute function public.perm_log_calendar();
  drop trigger if exists perm_log on public.profile_access_grants;
  create trigger perm_log after insert or update on public.profile_access_grants for each row execute function public.perm_log_profile();

  -- Start with the personal changes and profile access already in place, which have always kept who and when.
  if v_first then
    insert into perm_old select granted_at, granted_by, 'profile', grantee, scope, 'on', expires_on, array_to_string(subteams, ', ') from public.profile_access_grants where granted_by is not null;
    insert into perm_old select revoked_at, revoked_by, 'profile', grantee, scope, 'off', null, array_to_string(subteams, ', ') from public.profile_access_grants where revoked_at is not null and revoked_by is not null;
    insert into public.perm_log (at, by, app, user_id, perm, now, until, note)
    select at, by, app, user_id, perm, now, until, note from perm_old order by at;
  end if;
  drop table perm_old;
end $$;

-- p: {"app": key, "user": id, "before": the last id already shown}. All optional. Newest first, 100 at a time.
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

revoke execute on function public.perm_log_add(text, uuid, uuid, text, text, text, text, date, text), public.perm_log_role(), public.perm_log_person(),
  public.perm_log_calendar(), public.perm_log_profile(), public.settings_history(jsonb) from public, anon, authenticated;
grant execute on function public.settings_history(jsonb) to authenticated, service_role;
