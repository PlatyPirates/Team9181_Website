-- Scouting: the Match day panel (our own matches, what's next, live queue times from Nexus).
-- Run after 0076. Safe to run twice. If 0075 is ever run again, run 0076 and this again after it.
--
-- The panel shows on Scouting > Overview and on the competition's own Team Events page. A Team Events page finds its
-- scouting event by its dates, unless someone who runs scouting events picks the page by hand.

alter table public.sct_events add column if not exists portal_event_id uuid references public.evt_events(id) on delete set null;

-- Which scouting event goes with a Team Events page.
create or replace function public.sct_event_for(p_portal uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.sct_events s, public.evt_events e
  where e.id = p_portal and (
    s.portal_event_id = e.id
    or (s.portal_event_id is null and s.starts_on is not null
      and exists (select 1 from public.evt_types t where t.key = e.type_key and t.hour_type = 'competition')
      and s.starts_on <= (e.ends_at at time zone 'America/Chicago')::date
      and coalesce(s.ends_on, s.starts_on) >= (e.starts_at at time zone 'America/Chicago')::date))
  order by (s.portal_event_id = e.id) desc nulls last, s.active desc, s.starts_on limit 1;
$$;

-- Our matches only. The schedule is public information, so any active member may see it, even without Scouting.
create or replace function public.sct_match_day(p_portal uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ev uuid;
begin
  if not public.is_active_member() then raise exception 'You don''t have permission to do that.'; end if;
  if p_portal is null then select id into ev from public.sct_events where active;
  elsif public.evt_visible(p_portal, auth.uid()) then ev := public.sct_event_for(p_portal); end if;
  return (
    select jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts_on, 'ends', s.ends_on, 'active', s.active,
      'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label) order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]')
        from public.sct_matches m where m.event_id = s.id and 9181 = any (m.teams)),
      'teams', (select coalesce(jsonb_object_agg(t.team, t.name), '{}') from public.sct_teams t where t.event_id = s.id and t.name is not null))
    from public.sct_events s where s.id = ev);
end $$;

-- The website asks this before it asks Nexus, so Nexus is only called for the current event, around its dates.
create or replace function public.sct_live_event()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'key', case when code ~* '^demo' then lower(code) else extract(year from starts_on)::int || lower(code) end)
  from public.sct_events
  where active and code is not null and (code ~* '^demo' or (now() at time zone 'America/Chicago')::date between starts_on - 1 and coalesce(ends_on, starts_on) + 1);
$$;

-- Competitions someone can tie a scouting event to, and which one is picked now.
create or replace function public.sct_portal_events(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  return jsonb_build_object(
    'picked', (select portal_event_id from public.sct_events where id = p_event),
    'options', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'starts', e.starts_at) order by e.starts_at desc), '[]')
      from public.evt_events e join public.evt_types t on t.key = e.type_key
      where t.hour_type = 'competition' and e.status not in ('pitch', 'declined', 'cancelled') and public.evt_visible(e.id, auth.uid())));
end $$;

create or replace function public.sct_event_link(p_event uuid, p_portal uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  if p_portal is not null and not public.evt_visible(p_portal, auth.uid()) then raise exception 'That event wasn''t found.'; end if;
  update public.sct_events set portal_event_id = p_portal where id = p_event;
end $$;

revoke execute on function public.sct_event_for(uuid), public.sct_match_day(uuid), public.sct_live_event(), public.sct_portal_events(uuid), public.sct_event_link(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sct_match_day(uuid), public.sct_portal_events(uuid), public.sct_event_link(uuid, uuid) to authenticated, service_role;
grant execute on function public.sct_live_event() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
