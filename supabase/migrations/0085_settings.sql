-- Settings app (2026-12-26). Run after 0084. Safe to re-run.
--
-- The Permissions placeholder becomes Settings: one place for every app's settings, permissions and
-- notifications. Nothing is copied here. Settings reads and writes the same rows the apps use.
--
-- 1. Calendar alerts and Join Us alerts get their own email and phone switches, like every other app.
--    Until now they shared "Email me" on the Profile page, which no other app listened to.
--    Each app's phone alerts can also go to an ntfy topic of their own (ntfy_topics).
-- 2. settings_scope():  which settings and permissions the caller can change, in one call.
-- 3. settings_person(): everything one person can do, in the apps the caller manages.

-- ============================================================
-- 1. Own switches for Calendar and Join Us alerts
-- ============================================================
do $$
begin
  -- Filled in once, from what each person has today, so nobody's alerts change. A re-run leaves them alone.
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'notification_prefs' and column_name = 'cal_alert_email') then
    alter table public.notification_prefs
      add column cal_alert_email boolean not null default true,
      add column cal_alert_push boolean not null default true,
      add column join_email boolean not null default true,
      add column join_push boolean not null default true;
    update public.notification_prefs
       set cal_alert_email = cal_alerts and email_alerts,
           cal_alert_push = cal_alerts,
           join_email = email_alerts
     where user_id is not null;
  end if;
end $$;

-- Optional phone topics of their own, by row in Settings > My Notifications: {"tasks": "my-tasks-topic", …}.
-- {"tasks": {"off": "my-tasks-topic"}} is one that was turned off. Those, and anything not listed, go to the main one, ntfy_topic.
alter table public.notification_prefs add column if not exists ntfy_topics jsonb not null default '{}'::jsonb;

comment on column public.notification_prefs.email_alerts is 'Not used since 0085. See cal_alert_email and join_email.';
comment on column public.notification_prefs.cal_alerts is 'Not used since 0085. See cal_alert_email and cal_alert_push.';

-- ============================================================
-- 2. What the caller can change
-- ============================================================
-- {"finances": ["settings","manage_permissions"], …}. Keys are the app keys in lib/portal-apps.ts.
-- Calendar goes by the boxes ticked for the person, Team Admins too, because that is what the Calendar app checks.
-- Lead-only pages (Recruiting, Crew Roster counts, Website) go by role in the app, not by this.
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
    'finances',      array(select w from unnest(array['settings','manage_budget','grant_access','manage_permissions']) w where public.fin_can(w))
  );
$$;

-- ============================================================
-- 3. One person, across the apps the caller manages
-- ============================================================
-- {"tasks": [{"key","label","description","grp","role","allow","expires_on"}, …], …} in each app's own order.
-- role = what their role gives them. allow = their personal setting: true, false, or null for none.
-- Calendar has no role defaults, so there `role` is null and `allow` is simply on or off.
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
      ('training','trn','funding_role_key'), ('tasks','tsk','evt_role_key'), ('purchases','pur','funding_role_key'), ('finances','fin','funding_role_key')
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

revoke execute on function public.settings_scope(), public.settings_person(uuid) from public, anon;
grant execute on function public.settings_scope(), public.settings_person(uuid) to authenticated, service_role;
