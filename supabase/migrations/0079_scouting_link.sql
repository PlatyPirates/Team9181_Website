-- Scouting and Team Events: make a competition in one app and have it in the other too.
-- Run after 0078. Safe to run twice. If 0075 is ever run again, run 0076 to 0079 again after it.

-- The days a team event covers, in Central time. An all-day event ends at the midnight after its last day,
-- give or take an hour when the clocks change that day.
create or replace function public.sct_portal_days(p_starts timestamptz, p_ends timestamptz, out d1 date, out d2 date)
language sql immutable set search_path = public as $$
  select (p_starts at time zone 'America/Chicago')::date, greatest((p_starts at time zone 'America/Chicago')::date, ((p_ends - interval '2 hours') at time zone 'America/Chicago')::date);
$$;

-- Which scouting event goes with a Team Events page (0077's, with the days counted as above).
create or replace function public.sct_event_for(p_portal uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.evt_events e cross join lateral public.sct_portal_days(e.starts_at, e.ends_at) d, public.sct_events s
  where e.id = p_portal and (
    s.portal_event_id = e.id
    or (s.portal_event_id is null and s.starts_on is not null
      and exists (select 1 from public.evt_types t where t.key = e.type_key and t.hour_type = 'competition')
      and s.starts_on <= d.d2 and coalesce(s.ends_on, s.starts_on) >= d.d1))
  order by (s.portal_event_id = e.id) desc nulls last, s.active desc, s.starts_on limit 1;
$$;

-- The scouting event for a competition. Makes one if there isn't one yet, with the newest published season pack.
create or replace function public.sct_event_from_portal(p_portal uuid, p_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.evt_events; r uuid; d record;
begin
  perform public.sct_need('manage_event');
  select * into e from public.evt_events where id = p_portal;
  if e.id is null or not public.evt_visible(p_portal, auth.uid()) then raise exception 'That event wasn''t found.'; end if;
  if not exists (select 1 from public.evt_types t where t.key = e.type_key and t.hour_type = 'competition') then raise exception 'Only a competition can have scouting.'; end if;
  r := public.sct_event_for(p_portal);
  if r is null then
    select * into d from public.sct_portal_days(e.starts_at, e.ends_at);
    insert into public.sct_events (name, starts_on, ends_on, pack_id, active)
    values (left(trim(e.title), 100), d.d1, d.d2, (select k.id from public.sct_packs k where k.version > 0 order by k.season desc, k.updated_at desc limit 1),
      not exists (select 1 from public.sct_events where active)) returning id into r;
  end if;
  update public.sct_events set portal_event_id = p_portal, code = coalesce(code, nullif(upper(left(trim(p_code), 12)), '')) where id = r;
  return r;
end $$;

-- For the competition's page: its scouting event, and whether this person may set one up.
create or replace function public.sct_portal_state(p_portal uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.sct_can('open_app') or not public.evt_visible(p_portal, auth.uid()) then return null; end if;
  return jsonb_build_object('manage', public.sct_can('manage_event'),
    'event', (select jsonb_build_object('id', s.id, 'name', s.name) from public.sct_events s where s.id = public.sct_event_for(p_portal)));
end $$;

-- 0077's, plus the page that goes with the event now (picked, or found by its dates) and whether this person may make one.
create or replace function public.sct_portal_events(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  return jsonb_build_object(
    'picked', (select portal_event_id from public.sct_events where id = p_event),
    'create', public.evt_can('create'),
    'found', (select e.id from public.evt_events e join public.evt_types t on t.key = e.type_key
      where t.hour_type = 'competition' and e.status not in ('pitch', 'declined', 'cancelled') and public.evt_visible(e.id, auth.uid()) and public.sct_event_for(e.id) = p_event
      order by (e.id = (select portal_event_id from public.sct_events where id = p_event)) desc nulls last, e.starts_at limit 1),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'starts', e.starts_at) order by e.starts_at desc), '[]')
      from public.evt_events e join public.evt_types t on t.key = e.type_key
      where t.hour_type = 'competition' and e.status not in ('pitch', 'declined', 'cancelled') and public.evt_visible(e.id, auth.uid())));
end $$;

-- When a competition moves or is renamed in Team Events, its scouting event follows, unless someone gave it other dates or another name.
create or replace function public.sct_follow_portal()
returns trigger language plpgsql security definer set search_path = public as $$
declare o record; n record;
begin
  select * into o from public.sct_portal_days(old.starts_at, old.ends_at);
  select * into n from public.sct_portal_days(new.starts_at, new.ends_at);
  update public.sct_events set starts_on = n.d1, ends_on = n.d2 where portal_event_id = new.id and starts_on = o.d1 and coalesce(ends_on, starts_on) = o.d2;
  update public.sct_events set name = left(trim(new.title), 100) where portal_event_id = new.id and name = left(trim(old.title), 100);
  return new;
end $$;
drop trigger if exists sct_follow_portal on public.evt_events;
create trigger sct_follow_portal after update of starts_at, ends_at, title on public.evt_events
  for each row when (old.starts_at is distinct from new.starts_at or old.ends_at is distinct from new.ends_at or old.title is distinct from new.title)
  execute function public.sct_follow_portal();

revoke execute on function public.sct_portal_days(timestamptz, timestamptz), public.sct_event_for(uuid), public.sct_event_from_portal(uuid, text), public.sct_portal_state(uuid),
  public.sct_portal_events(uuid), public.sct_follow_portal() from public, anon, authenticated;
grant execute on function public.sct_event_from_portal(uuid, text), public.sct_portal_state(uuid), public.sct_portal_events(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
