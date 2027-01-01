-- Checklists: a list linked to a Calendar event also shows on that event's Team Events page (2027-01-01).
-- Run after 0125. Safe to run twice. If 0124 or 0125 is ever run again, run this one again after it.
--
-- A Calendar event and its team event are the same event (evt_events.calendar_event_id + occurrence). Before this, a
-- list linked from the Calendar side didn't show on the Team Events side.

-- The team events a list is for, linked from either side.
create or replace function public.chk_teams(p_list uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select k.event_id from public.chk_links k where k.list_id = p_list and k.event_id is not null
  union
  select e.id from public.chk_links k join public.evt_events e on e.calendar_event_id = k.calendar_event_id and e.occurrence = k.occurrence
   where k.list_id = p_list and e.status not in ('declined','cancelled');
$$;
revoke execute on function public.chk_teams(uuid) from public, anon, authenticated;
grant execute on function public.chk_teams(uuid) to service_role;

-- The rest are as in 0125, using chk_teams. An event on both sides is named once, as the team event.
create or replace function public.chk_about(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  with k as (
    select e.starts_at s, jsonb_build_object('kind', 'event', 'id', e.id, 'occ', '', 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'opens', public.evt_visible(e.id)) v
      from public.evt_events e where e.id in (select public.chk_teams(l.id)) and (public.evt_visible(e.id) or exists (select 1 from public.chk_links x where x.list_id = l.id and x.event_id = e.id))
    union all
    select t.s, jsonb_build_object('kind', 'cal', 'id', c.id, 'occ', x.occurrence, 'title', coalesce(z.title, c.title), 'start', t.s, 'end', coalesce(z.ends_at, t.s + (c.ends_at - c.starts_at)), 'opens', false)
      from public.chk_links x join public.calendar_events c on c.id = x.calendar_event_id and not c.is_private
      left join public.calendar_event_exceptions z on z.event_id = c.id and x.occurrence <> '' and z.original_start = nullif(x.occurrence, '')::timestamptz
      cross join lateral (select coalesce(z.starts_at, nullif(x.occurrence, '')::timestamptz, c.starts_at) s) t
     where x.list_id = l.id
       and not exists (select 1 from public.evt_events e where e.calendar_event_id = c.id and e.occurrence = x.occurrence and e.status not in ('declined','cancelled') and public.evt_visible(e.id))
       and (auth.uid() is null or public.cal_can_see_event(c.id, auth.uid())))
  select jsonb_build_object('links', coalesce((select jsonb_agg(v order by s) from k), '[]'),
    'event', (select v from k where v->>'kind' = 'event' order by s limit 1), 'cal', (select v from k where v->>'kind' = 'cal' order by s limit 1));
$$;

create or replace function public.chk_runs(l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.chk_can('view', uid) and (not l.staff_only or public.chk_is_staff(uid)) and (
    public.chk_can('run_all', uid)
    or exists (select 1 from public.chk_runners r where r.list_id = l.id and r.member_id = uid)
    or (public.chk_can('run_subteam', uid) and (l.created_by = uid or public.chk_in_subteam(l.subteam, uid)))
    or exists (select 1 from public.chk_teams(l.id) k where public.evt_manages(k, uid)));
$$;

create or replace function public.chk_sees(l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when l.id is null or not public.chk_can('view', uid) then false
    when public.chk_runs(l, uid) then true
    when l.staff_only and not public.chk_is_staff(uid) then false
    when public.chk_named(l.id, uid) then true
    when l.people_only then exists (select 1 from public.chk_sections s where s.list_id = l.id and public.chk_in_subteam(s.subteam, uid))
                         or exists (select 1 from public.chk_items i where i.list_id = l.id and public.chk_in_subteam(i.subteam, uid))
    when (select role from public.profiles where id = uid) = 'parent' then
      exists (select 1 from public.evt_signups g where g.event_id in (select public.chk_teams(l.id)) and g.member_id = uid and g.status = 'going')
    else not exists (select 1 from public.chk_links k where k.list_id = l.id and k.event_id is not null)
      or exists (select 1 from public.chk_links k where k.list_id = l.id and (k.event_id is null or public.evt_visible(k.event_id, uid)))
  end;
$$;

create or replace function public.chk_bosses(l public.chk_lists)
returns setof uuid language plpgsql stable security definer set search_path = public as $$
begin
  return query select r.member_id from public.chk_runners r where r.list_id = l.id
    union select o.member_id from public.evt_organizers o where o.event_id in (select public.chk_teams(l.id));
  if not found then
    return query select l.created_by where l.created_by is not null;
    if not found then return query select p.id from public.profiles p where p.role = 'lead' and p.status = 'active'; end if;
  end if;
end $$;

create or replace function public.chk_event(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare host boolean := public.evt_manages(p_event); t text;
begin
  if not public.chk_can('view') or not public.evt_visible(p_event) then return null; end if;
  select y.hour_type into t from public.evt_events e left join public.evt_types y on y.key = e.type_key where e.id = p_event;
  return jsonb_build_object('starts', host or public.chk_can('run_subteam') or public.chk_can('run_all'),
    'lists', (select coalesce(jsonb_agg(public.chk_card(l) || jsonb_build_object('mine', (select count(*) from public.chk_mine() m where m.list_id = l.id and m.whose = 'direct' and m.state in ('open','stuck'))) order by l.created_at), '[]')
                from public.chk_lists l where p_event in (select public.chk_teams(l.id)) and public.chk_sees(l)),
    'templates', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from public.chk_templates x
                   where (not x.staff_only or public.chk_is_staff()) and (x.offer = 'all' or (x.offer = 'competition' and t = 'competition') or (x.offer = 'outreach' and t in ('outreach','service')))));
end $$;

notify pgrst, 'reload schema';
