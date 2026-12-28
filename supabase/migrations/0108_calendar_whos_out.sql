-- 0108: who's out and who's coming, on the Calendar. Run after 0107. Safe to run more than once.
--  * Parents and alumni aren't expected at events, so they only count when they answer.
--  * One answer per person: "Can't make it", late, leaving early and online live in att_away (the same notices as
--    Attendance > Away); "Coming" and "Not sure" stay in calendar_rsvps. No answer = coming.
--  * Any active member sees names and dates. Notes stay with the person, their parent, mentors and Leads,
--    unless the person ticks "Let the team see this note".
--  * Looks and sizes are saved per member, with a team default Leads can set.

alter table public.notification_prefs add column if not exists cal_out_look jsonb;
alter table public.calendar_settings add column if not exists out_look jsonb;
alter table public.att_away add column if not exists note_shared boolean not null default false;
comment on column public.att_away.note_shared is 'The person ticked "Let the team see this note".';

-- Categories nobody has to "come" to. Leads change this under Calendar > Admin > Categories.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'calendar_categories' and column_name = 'ask_coming') then
    alter table public.calendar_categories add column ask_coming boolean not null default true;
    update public.calendar_categories set ask_coming = false where name ~* '(deadline|holiday|no meeting|no school|birthday)';
  end if;
end $$;
comment on column public.calendar_categories.ask_coming is 'Events in this category show who''s coming and who''s out.';

-- Old "Can't go" answers become the same notice as everywhere else.
insert into public.att_away (member_id, event_id, occurrence_start, kind)
select r.user_id, r.event_id, coalesce(public.cal_occ_at(r.occurrence), e.starts_at), 'away'
  from public.calendar_rsvps r join public.calendar_events e on e.id = r.event_id
 where r.response = 'no'
on conflict (member_id, event_id, occurrence_start) where event_id is not null do nothing;
delete from public.calendar_rsvps where response = 'no';

-- Everything the Calendar needs to work out who's coming between two times. The browser does the sums.
create or replace function public.cal_attendance(p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); ids uuid[]; kids uuid[]; notes boolean; d1 date; d2 date;
begin
  if not public.is_active_member() then raise exception 'Sign in again.'; end if;
  if p_to <= p_from or p_to > p_from + interval '100 days' then raise exception 'Pick a shorter range.'; end if;
  d1 := (p_from at time zone 'America/Chicago')::date; d2 := (p_to at time zone 'America/Chicago')::date;
  kids := public.cal_viewer_ids(me);
  notes := public.att_can('see_history');
  select coalesce(array_agg(e.id), '{}') into ids from public.calendar_events e
   where not e.is_private and e.id in (select public.calendar_visible_event_ids(me, p_from, p_to));
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_display_name(p), 'guest', p.role = 'parent' or coalesce(p.is_alumni, false)) order by public.att_display_name(p), p.id), '[]')
                 from public.profiles p where p.status = 'active'
                  and (not (p.role = 'parent' or coalesce(p.is_alumni, false)) or exists (select 1 from public.calendar_rsvps r where r.user_id = p.id and r.event_id = any(ids))
                       or exists (select 1 from public.att_away a where a.member_id = p.id and a.event_id = any(ids)))),
    'groups', (select coalesce(jsonb_object_agg(g.id, g.who), '{}') from (
                 select gm.group_id as id, jsonb_agg(gm.user_id) as who from public.calendar_group_members gm
                  where not gm.excluded and gm.group_id in (select eg.group_id from public.calendar_event_groups eg where eg.event_id = any(ids))
                  group by gm.group_id) g),
    'away', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'who', a.member_id, 'event', a.event_id, 'occ', a.occurrence_start,
                      'from', a.date_from, 'to', a.date_to, 'kind', a.kind, 'at', to_char(a.at_time, 'HH24:MI'),
                      'note', case when notes or a.note_shared or a.member_id = any(kids) then a.note end, 'shared', a.note_shared) order by a.created_at), '[]')
               from public.att_away a
              where a.event_id = any(ids) or (a.date_from <= d2 and a.date_to >= d1)),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('who', r.user_id, 'event', r.event_id, 'occ', r.occurrence, 'say', r.response)), '[]')
                  from public.calendar_rsvps r where r.event_id = any(ids)));
end $$;

-- Your own answer, or your student's. Everything below checks this first.
create or replace function public.cal_answer_for(p_user uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare who uuid := coalesce(p_user, auth.uid());
begin
  if not public.is_active_member() then raise exception 'Sign in again.'; end if;
  if who <> auth.uid() and not public.is_guardian_of(who) then raise exception 'You can only answer for yourself or your student.'; end if;
  if coalesce((select s.view_only from public.calendar_settings s where s.id), false) and not public.is_lead() then
    raise exception 'The calendar is view-only right now. Ask a Lead if something needs changing.';
  end if;
  return who;
end $$;

-- One answer for one event date: yes, maybe, away, late, early, online, or null to go back to no answer.
drop function if exists public.cal_set_status(uuid, text, uuid, text, time, text);
create or replace function public.cal_set_status(p_event uuid, p_occ text, p_user uuid, p_status text, p_at time default null, p_note text default null, p_share boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid := public.cal_answer_for(p_user); e public.calendar_events; at_start timestamptz; k text;
begin
  select * into e from public.calendar_events where id = p_event;
  if e.id is null or e.is_private or e.status <> 'approved' or not public.cal_can_see_event(e.id, auth.uid()) then
    raise exception 'That event isn''t on your calendar.';
  end if;
  if p_status is not null and p_status not in ('yes','maybe','away','late','early','online') then raise exception 'Pick an answer.'; end if;
  if p_status in ('late','early') and p_at is null then raise exception 'About what time?'; end if;
  if e.rrule is null then
    k := ''; at_start := e.starts_at;
    delete from public.att_away where member_id = who and event_id = e.id;
  else
    at_start := public.cal_occ_at(p_occ);
    if at_start is null then raise exception 'Pick a date.'; end if;
    k := public.cal_occ_text(at_start);
    delete from public.att_away where member_id = who and event_id = e.id and occurrence_start = at_start;
  end if;
  if p_status in ('yes','maybe') then
    insert into public.calendar_rsvps (event_id, occurrence, user_id, response) values (e.id, k, who, p_status)
    on conflict (event_id, occurrence, user_id) do update set response = excluded.response;
    return;
  end if;
  delete from public.calendar_rsvps where event_id = e.id and occurrence = k and user_id = who;
  if p_status is not null then
    insert into public.att_away (member_id, event_id, occurrence_start, kind, at_time, note, note_shared)
    values (who, e.id, at_start, p_status, case when p_status in ('late','early') then p_at end, nullif(left(trim(p_note), 200), ''),
            coalesce(p_share, false) and nullif(trim(p_note), '') is not null);
    perform public.cal_log(e.id, e.title, who, 'rsvp', jsonb_build_object('response', p_status, 'occurrence', k));
  end if;
end $$;

-- Out for a run of dates. kind away = all day, early = out from p_at on, late = out until p_at.
drop function if exists public.cal_block_dates(uuid, date, date, text, time, text);
create or replace function public.cal_block_dates(p_user uuid, p_from date, p_to date, p_kind text default 'away', p_at time default null, p_note text default null, p_share boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare who uuid := public.cal_answer_for(p_user); made uuid;
begin
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Pick the first and last day.'; end if;
  if p_to > p_from + 366 then raise exception 'That''s more than a year. Pick fewer days.'; end if;
  if p_to < (now() at time zone 'America/Chicago')::date then raise exception 'Those days are already over.'; end if;
  if p_kind not in ('away','late','early') then raise exception 'Pick all day or part of the day.'; end if;
  if p_kind <> 'away' and p_at is null then raise exception 'About what time?'; end if;
  insert into public.att_away (member_id, date_from, date_to, kind, at_time, note, note_shared)
  values (who, p_from, p_to, p_kind, case when p_kind <> 'away' then p_at end, nullif(left(trim(p_note), 200), ''),
          coalesce(p_share, false) and nullif(trim(p_note), '') is not null) returning id into made;
  return made;
end $$;

create or replace function public.cal_unblock(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  select member_id into who from public.att_away where id = p_id and date_from is not null;
  if who is null then return; end if;
  perform public.cal_answer_for(who);
  delete from public.att_away where id = p_id;
end $$;

-- Share or hide the note on dates already blocked out.
create or replace function public.cal_share_note(p_id uuid, p_share boolean)
returns void language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  select member_id into who from public.att_away where id = p_id;
  if who is null then return; end if;
  perform public.cal_answer_for(who);
  update public.att_away set note_shared = coalesce(p_share, false) and note is not null where id = p_id;
end $$;

revoke all on function public.cal_attendance(timestamptz, timestamptz), public.cal_answer_for(uuid),
  public.cal_set_status(uuid, text, uuid, text, time, text, boolean), public.cal_block_dates(uuid, date, date, text, time, text, boolean), public.cal_unblock(uuid), public.cal_share_note(uuid, boolean) from public, anon;
grant execute on function public.cal_attendance(timestamptz, timestamptz), public.cal_set_status(uuid, text, uuid, text, time, text, boolean),
  public.cal_block_dates(uuid, date, date, text, time, text, boolean), public.cal_unblock(uuid), public.cal_share_note(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
