-- Checklists: one list for several events (2027-01-01). Run after 0124. Safe to run twice.
-- If 0124 is ever run again, run this one again after it.
--
-- A list can be linked to any number of Team Events and Calendar dates. chk_links holds them. The event columns on
-- chk_lists keep the first one.

create table if not exists public.chk_links (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.chk_lists(id) on delete cascade,
  event_id uuid references public.evt_events(id) on delete cascade,
  calendar_event_id uuid references public.calendar_events(id) on delete cascade,
  occurrence text not null default '',           -- '' or the original start of that date (ISO, UTC), as in evt_events
  check (num_nonnulls(event_id, calendar_event_id) = 1)
);
create unique index if not exists chk_links_one_event on public.chk_links (list_id, event_id) where event_id is not null;
create unique index if not exists chk_links_one_date on public.chk_links (list_id, calendar_event_id, occurrence) where calendar_event_id is not null;
create index if not exists chk_links_event on public.chk_links (event_id);
create index if not exists chk_links_cal on public.chk_links (calendar_event_id, occurrence);
-- Nobody reads it directly: the chk_* functions decide.
alter table public.chk_links enable row level security;
drop trigger if exists chk_links_ping on public.chk_links;
create trigger chk_links_ping after insert or update or delete on public.chk_links for each statement execute function public.chk_ping();

-- Lists made before this. Only ones with no links yet, so running it again doesn't bring back a link someone took off.
insert into public.chk_links (list_id, event_id) select l.id, l.event_id from public.chk_lists l
  where l.event_id is not null and not exists (select 1 from public.chk_links k where k.list_id = l.id);
insert into public.chk_links (list_id, calendar_event_id, occurrence) select l.id, l.calendar_event_id, l.occurrence from public.chk_lists l
  where l.calendar_event_id is not null and not exists (select 1 from public.chk_links k where k.list_id = l.id);

-- Lists that start themselves are made with the event columns.
create or replace function public.chk_first_link()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.event_id is not null then insert into public.chk_links (list_id, event_id) values (new.id, new.event_id);
  elsif new.calendar_event_id is not null then insert into public.chk_links (list_id, calendar_event_id, occurrence) values (new.id, new.calendar_event_id, new.occurrence); end if;
  return null;
end $$;
drop trigger if exists chk_first_link on public.chk_lists;
create trigger chk_first_link after insert on public.chk_lists for each row execute function public.chk_first_link();

-- p: [{kind: 'event' | 'cal', id, occ?}]. Takes off the ones left out, except any this person can't see.
create or replace function public.chk_put_links(p_list uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare k jsonb; i uuid; o text; f public.chk_links;
begin
  if jsonb_array_length(coalesce(p, '[]')) > 50 then raise exception 'That''s too many events for one list.'; end if;
  delete from public.chk_links x where x.list_id = p_list
    and case when x.event_id is not null then public.evt_visible(x.event_id) else public.cal_can_see_event(x.calendar_event_id, auth.uid()) end
    and not exists (select 1 from jsonb_array_elements(coalesce(p, '[]')) j where (j->>'kind' = 'event' and (j->>'id')::uuid = x.event_id)
      or (j->>'kind' = 'cal' and (j->>'id')::uuid = x.calendar_event_id and coalesce(j->>'occ', '') = x.occurrence));
  for k in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    i := (k->>'id')::uuid; o := coalesce(k->>'occ', '');
    if k->>'kind' = 'event' then
      continue when exists (select 1 from public.chk_links where list_id = p_list and event_id = i);
      if not public.evt_visible(i) then raise exception 'One of those events is gone. Take it off and try again.'; end if;
      insert into public.chk_links (list_id, event_id) values (p_list, i);
    else
      continue when exists (select 1 from public.chk_links where list_id = p_list and calendar_event_id = i and occurrence = o);
      if not public.cal_can_see_event(i, auth.uid()) or exists (select 1 from public.calendar_events where id = i and is_private) then raise exception 'One of those calendar events is gone. Take it off and try again.'; end if;
      perform nullif(o, '')::timestamptz;  -- a date, or this stops here
      insert into public.chk_links (list_id, calendar_event_id, occurrence) values (p_list, i, o);
    end if;
  end loop;
  select x.* into f from public.chk_links x left join public.evt_events e on e.id = x.event_id left join public.calendar_events c on c.id = x.calendar_event_id
    where x.list_id = p_list order by coalesce(e.starts_at, nullif(x.occurrence, '')::timestamptz, c.starts_at) limit 1;
  update public.chk_lists set event_id = f.event_id, calendar_event_id = f.calendar_event_id, occurrence = coalesce(f.occurrence, '') where id = p_list;
end $$;

-- What a list is for, soonest first. A date that was moved or renamed on the Calendar shows as it is now.
-- 'event' and 'cal' are the first of each, as before.
create or replace function public.chk_about(l public.chk_lists)
returns jsonb language sql stable security definer set search_path = public as $$
  with k as (
    select e.starts_at s, jsonb_build_object('kind', 'event', 'id', e.id, 'occ', '', 'title', e.title, 'start', e.starts_at, 'end', e.ends_at, 'opens', public.evt_visible(e.id)) v
      from public.chk_links x join public.evt_events e on e.id = x.event_id where x.list_id = l.id
    union all
    select t.s, jsonb_build_object('kind', 'cal', 'id', c.id, 'occ', x.occurrence, 'title', coalesce(z.title, c.title), 'start', t.s, 'end', coalesce(z.ends_at, t.s + (c.ends_at - c.starts_at)), 'opens', false)
      from public.chk_links x join public.calendar_events c on c.id = x.calendar_event_id and not c.is_private
      left join public.calendar_event_exceptions z on z.event_id = c.id and x.occurrence <> '' and z.original_start = nullif(x.occurrence, '')::timestamptz
      cross join lateral (select coalesce(z.starts_at, nullif(x.occurrence, '')::timestamptz, c.starts_at) s) t
     where x.list_id = l.id and (auth.uid() is null or public.cal_can_see_event(c.id, auth.uid())))
  select jsonb_build_object('links', coalesce((select jsonb_agg(v order by s) from k), '[]'),
    'event', (select v from k where v->>'kind' = 'event' order by s limit 1), 'cal', (select v from k where v->>'kind' = 'cal' order by s limit 1));
$$;

-- The rest are as in 0124, looking at every linked event instead of one.
create or replace function public.chk_runs(l public.chk_lists, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.chk_can('view', uid) and (not l.staff_only or public.chk_is_staff(uid)) and (
    public.chk_can('run_all', uid)
    or exists (select 1 from public.chk_runners r where r.list_id = l.id and r.member_id = uid)
    or (public.chk_can('run_subteam', uid) and (l.created_by = uid or public.chk_in_subteam(l.subteam, uid)))
    or exists (select 1 from public.chk_links k where k.list_id = l.id and k.event_id is not null and public.evt_manages(k.event_id, uid)));
$$;

-- Linked to team events that are all still hidden from someone: they don't see the list either.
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
      exists (select 1 from public.evt_signups g join public.chk_links k on k.event_id = g.event_id where k.list_id = l.id and g.member_id = uid and g.status = 'going')
    else not exists (select 1 from public.chk_links k where k.list_id = l.id and k.event_id is not null)
      or exists (select 1 from public.chk_links k where k.list_id = l.id and (k.event_id is null or public.evt_visible(k.event_id, uid)))
  end;
$$;

create or replace function public.chk_bosses(l public.chk_lists)
returns setof uuid language plpgsql stable security definer set search_path = public as $$
begin
  return query select r.member_id from public.chk_runners r where r.list_id = l.id
    union select o.member_id from public.evt_organizers o join public.chk_links k on k.event_id = o.event_id where k.list_id = l.id;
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
                from public.chk_lists l where exists (select 1 from public.chk_links k where k.list_id = l.id and k.event_id = p_event) and public.chk_sees(l)),
    'templates', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from public.chk_templates x
                   where (not x.staff_only or public.chk_is_staff()) and (x.offer = 'all' or (x.offer = 'competition' and t = 'competition') or (x.offer = 'outreach' and t in ('outreach','service')))));
end $$;

create or replace function public.chk_calendar(p_cal uuid, p_occ text default '')
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.chk_can('view') and public.cal_can_see_event(p_cal, auth.uid()) then jsonb_build_object('starts', public.chk_can('run_subteam') or public.chk_can('run_all'),
    'lists', (select coalesce(jsonb_agg(public.chk_card(l) order by l.created_at), '[]') from public.chk_lists l
               where public.chk_sees(l) and exists (select 1 from public.chk_links k where k.list_id = l.id and ((k.calendar_event_id = p_cal and k.occurrence = coalesce(p_occ, ''))
                  or k.event_id in (select e.id from public.evt_events e where e.calendar_event_id = p_cal and e.occurrence = coalesce(p_occ, '')))))) end;
$$;

create or replace function public.chk_start(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lid uuid; t public.chk_templates; x jsonb;
  links jsonb := case when p ? 'links' then p->'links' when nullif(p->>'event', '') is not null then jsonb_build_array(jsonb_build_object('kind', 'event', 'id', p->>'event'))
                      when nullif(p->>'cal', '') is not null then jsonb_build_array(jsonb_build_object('kind', 'cal', 'id', p->>'cal', 'occ', p->>'occ')) else '[]' end;
begin
  if not (public.chk_can('run_subteam') or public.chk_can('run_all') or (public.chk_can('view') and exists (select 1 from jsonb_array_elements(links) k where k->>'kind' = 'event' and public.evt_manages((k->>'id')::uuid)))) then raise exception 'You can''t start lists. Ask whoever runs the event, or a Lead.'; end if;
  if nullif(p->>'template', '') is not null then
    select * into t from public.chk_templates where id = (p->>'template')::uuid;
    if t.id is null or (t.staff_only and not public.chk_is_staff()) then raise exception 'That template is gone.'; end if;
  end if;
  if coalesce((p->>'staff_only')::boolean, false) and not public.chk_is_staff() then raise exception 'Only a mentor or Lead can keep a list to mentors and Leads.'; end if;
  -- Ids are made here, so a copy never lands on the list it came from.
  select coalesce(jsonb_agg((s - 'id') || jsonb_build_object('items', (select coalesce(jsonb_agg(i - 'id'), '[]') from jsonb_array_elements(coalesce(s->'items', '[]')) i))), '[]') into x from jsonb_array_elements(coalesce(p->'sections', '[]')) s;
  lid := public.chk_new_list((p - 'auto' - 'event' - 'cal' - 'occ') || jsonb_build_object('sections', x), auth.uid());
  perform public.chk_put_links(lid, links);
  perform public.chk_note(lid, null, 'Started the list' || coalesce(' from ' || t.name, ''));
  perform public.chk_tell(lid, '{}');
  return jsonb_build_object('id', lid, 'alerts', public.chk_waiting());
end $$;

create or replace function public.chk_save_list(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.chk_lists := public.chk_get((p->>'id')::uuid, true); r jsonb; before jsonb;
begin
  if coalesce((p->>'staff_only')::boolean, false) and not public.chk_is_staff() then raise exception 'Only a mentor or Lead can keep a list to mentors and Leads.'; end if;
  before := public.chk_given(l.id);
  r := case when p ? 'rounds' then public.chk_clean_rounds(p->'rounds') else l.rounds end;
  delete from public.chk_reminded d where d.list_id = l.id and (select x->>'due' from jsonb_array_elements(r) x where x->>'id' = d.round) is distinct from (select x->>'due' from jsonb_array_elements(l.rounds) x where x->>'id' = d.round);
  delete from public.chk_marks m using public.chk_items i where i.id = m.item_id and i.list_id = l.id and not exists (select 1 from jsonb_array_elements(r) x where x->>'id' = m.round);
  update public.chk_lists set title = coalesce(nullif(left(trim(p->>'title'), 120), ''), title), rounds = r, subteam = case when p ? 'subteam' then nullif(p->>'subteam', '') else subteam end,
    staff_only = coalesce((p->>'staff_only')::boolean, staff_only), people_only = coalesce((p->>'people_only')::boolean, people_only), assigned_only = coalesce((p->>'assigned_only')::boolean, assigned_only) where id = l.id;
  if p ? 'runners' then
    delete from public.chk_runners where list_id = l.id and not member_id = any (public.chk_ids(p->'runners'));
    insert into public.chk_runners (list_id, member_id) select l.id, x.id from public.profiles x where x.id = any (public.chk_ids(p->'runners')) and x.status = 'active' on conflict do nothing;
  end if;
  if p ? 'links' then perform public.chk_put_links(l.id, p->'links'); end if;
  if p ? 'sections' then
    perform public.chk_put_sections(l.id, p->'sections');
    delete from public.chk_items where list_id = l.id and id = any (public.chk_ids(p->'gone_items'));
    delete from public.chk_sections where list_id = l.id and id = any (public.chk_ids(p->'gone_sections'));
  end if;
  perform public.chk_note(l.id, null, 'Changed the list');
  perform public.chk_tell(l.id, before);
  return jsonb_build_object('id', l.id, 'alerts', public.chk_waiting());
end $$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.chk_first_link()'::regprocedure, 'public.chk_put_links(uuid, jsonb)'::regprocedure] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
