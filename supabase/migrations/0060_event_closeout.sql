-- 0060: Team Events close-out (SirFelix 2026-12-23).
-- Needs 0050_team_events.sql and 0053_team_event_prep.sql. Safe to run twice.
--
-- * A Lead (edit_any) can type in hours when people forgot to check in or out,
--   and mark the event Done in one step: evt_lead_hours(). Every change is kept
--   in evt_hours_log, and in the Attendance change log for the sessions it makes.
-- * evt_events.hours_as: what this one event's hours count as. Empty = whatever
--   the event type says. Social events have no hour type, so without this their
--   hours never reached Attendance / Hours.
-- * evt_docs.stage: 'after' = write-ups and files from after the event, shown
--   apart from the prep docs.

do $$
begin
  if to_regclass('public.evt_docs') is null then
    raise exception 'Run 0050_team_events.sql and 0053_team_event_prep.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. Columns
-- ============================================================
alter table public.evt_events add column if not exists hours_as text;
alter table public.evt_checkins add column if not exists lead_reason text;
alter table public.evt_docs add column if not exists stage text not null default 'prep';
do $$ begin
  alter table public.evt_events drop constraint if exists evt_events_hours_as_chk;
  alter table public.evt_events add constraint evt_events_hours_as_chk
    check (hours_as is null or hours_as in ('service','outreach','competition','social','none'));
  alter table public.evt_checkins drop constraint if exists evt_checkins_source_check;
  alter table public.evt_checkins add constraint evt_checkins_source_check check (source in ('list','qr','present','lead'));
  alter table public.evt_docs drop constraint if exists evt_docs_stage_chk;
  alter table public.evt_docs add constraint evt_docs_stage_chk check (stage in ('prep','after'));
  -- 'social' hours count in a member's total; the Hours board shows them as "Other".
  alter table public.att_sessions drop constraint if exists att_sessions_hour_type_chk;
  alter table public.att_sessions add constraint att_sessions_hour_type_chk
    check (hour_type is null or hour_type in ('service','outreach','competition','social'));
end $$;
grant select (stage) on public.evt_docs to authenticated;

-- ============================================================
-- 2. Who changed whose hours
-- ============================================================
create table if not exists public.evt_hours_log (
  id bigserial primary key,
  event_id uuid not null references public.evt_events(id) on delete cascade,
  member_id uuid references public.profiles(id) on delete cascade,
  old_in timestamptz, old_out timestamptz,
  new_in timestamptz, new_out timestamptz,       -- both empty = taken off the crew list
  actor_id uuid references public.profiles(id) on delete set null,
  reason text not null,
  at timestamptz not null default now()
);
create index if not exists evt_hours_log_event on public.evt_hours_log (event_id, at desc);
alter table public.evt_hours_log enable row level security;
revoke all on public.evt_hours_log from anon, authenticated;
grant select on public.evt_hours_log to authenticated;
drop policy if exists "read hours log" on public.evt_hours_log;
create policy "read hours log" on public.evt_hours_log for select
  using (public.evt_manages(event_id) or public.evt_can('see_private'));

-- ============================================================
-- 3. Done (as in 0050, plus hours_as and Lead-entered hours)
-- ============================================================
create or replace function public.evt_finish(p_event uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  e public.evt_events;
  ht text;
  made int := 0;
  c record;
  stop timestamptz;
  sid uuid;
begin
  select * into e from public.evt_events where id = p_event for update;
  if not found then raise exception 'Event not found.'; end if;
  if not public.evt_manages(p_event) then raise exception 'Only the organizers or a Lead can mark the crew list Done.'; end if;
  if e.status = 'done' then raise exception 'Already marked Done.'; end if;
  if e.status not in ('open','closed') then raise exception 'Only an open or closed event can be marked Done.'; end if;
  if e.hours_as is null then
    select hour_type into ht from public.evt_types where key = e.type_key;
  else
    ht := nullif(e.hours_as, 'none');
  end if;

  delete from public.att_sessions where team_event_id = e.id;
  if ht is not null then
    for c in select * from public.evt_checkins where event_id = e.id loop
      select coalesce(c.out_at,
             (select max(sh.ends_at) from public.evt_signups s join public.evt_shifts sh on sh.id = s.shift_id
               where s.event_id = e.id and s.member_id = c.member_id and s.status = 'going'),
             e.ends_at) into stop;
      -- Never more than 16 hours from one forgotten check-out. Hours a Lead typed in stand as typed.
      if c.source <> 'lead' then stop := least(stop, c.in_at + interval '16 hours'); end if;
      if stop <= c.in_at then continue; end if;
      stop := stop + make_interval(secs => (e.travel_hours * 3600)::int);
      insert into public.att_sessions (member_id, started_at, ended_at, source, kind, review, reviewed_by, reviewed_at,
                                       team_event_id, hour_type, note, created_by)
      values (c.member_id, c.in_at, stop, 'event', 'event', 'approved', me, now(), e.id, ht,
              left(e.title || case when e.travel_hours > 0 then ' (includes ' || e.travel_hours || ' h travel)' else '' end
                           || case when c.source = 'lead' then ' · hours entered by a Lead' else '' end, 1000), me)
      returning id into sid;
      if c.source = 'lead' then
        perform public.att_log(sid, c.member_id, 'added', null, null, c.in_at, stop, coalesce(c.by_id, me), c.lead_reason);
      end if;
      made := made + 1;
    end loop;
  end if;

  -- Signed up, never checked in, no away notice for that date: no-show.
  update public.evt_signups s set no_show = true, updated_at = now()
   where s.event_id = e.id and s.status = 'going'
     and not exists (select 1 from public.evt_checkins c2 where c2.event_id = e.id and c2.member_id = s.member_id)
     and not exists (select 1 from public.att_away a where a.member_id = s.member_id and a.kind = 'away'
                      and a.event_id is not distinct from e.calendar_event_id and e.calendar_event_id is not null);
  update public.evt_events set status = 'done', done_at = now(), done_by = me, updated_at = now() where id = e.id;
  return jsonb_build_object('ok', true, 'sessions', made, 'counted', ht is not null);
end $$;

-- ============================================================
-- 4. A Lead types in the hours and closes the event
-- ============================================================
-- p_rows: [{"member_id": "...", "hours": 3}, ...], only the people to change.
-- hours 0 takes someone off the crew list. Everyone else keeps their check-in.
-- Someone already checked in keeps their start time; otherwise time runs from
-- the start of their shift (or of the event). Works on a Done event too: its
-- hours are taken out and put back with the changes.
create or replace function public.evt_lead_hours(p_event uuid, p_rows jsonb, p_hours_as text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  e public.evt_events;
  why text := left(trim(coalesce(p_reason, '')), 500);
  r record;
  old public.evt_checkins;
  had boolean;
  signed boolean;
  t0 timestamptz;
  t1 timestamptz;
begin
  if not public.evt_can('edit_any') then raise exception 'Only a Lead can enter hours for other people.'; end if;
  select * into e from public.evt_events where id = p_event for update;
  if not found then raise exception 'Event not found.'; end if;
  if e.status not in ('open','closed','done') then raise exception 'Only an open, closed or finished event can take hours.'; end if;
  if e.starts_at > now() then raise exception 'This event hasn''t started yet.'; end if;
  if length(why) < 2 then raise exception 'Say briefly why (for example "everyone forgot to check in").'; end if;
  if p_hours_as is null or p_hours_as not in ('service','outreach','competition','social','none') then
    raise exception 'Pick what these hours count as.';
  end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then raise exception 'Unknown hours.'; end if;

  if e.status = 'done' then
    delete from public.att_sessions where team_event_id = e.id;
    update public.evt_signups set no_show = false where event_id = e.id;
    update public.evt_events set status = 'closed', done_at = null, done_by = null where id = e.id;
  end if;

  for r in select (x->>'member_id')::uuid as member_id, (x->>'hours')::numeric as hours
             from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x loop
    if r.member_id is null or r.hours is null or r.hours < 0 or r.hours > 100 then
      raise exception 'Hours have to be between 0 and 100.';
    end if;
    select * into old from public.evt_checkins where event_id = e.id and member_id = r.member_id;
    had := found;
    if r.hours = 0 then
      if had then
        delete from public.evt_checkins where event_id = e.id and member_id = r.member_id;
        insert into public.evt_hours_log (event_id, member_id, old_in, old_out, actor_id, reason)
        values (e.id, r.member_id, old.in_at, old.out_at, me, why);
      end if;
      continue;
    end if;
    select count(*) > 0, min(sh.starts_at) into signed, t0
      from public.evt_signups s join public.evt_shifts sh on sh.id = s.shift_id
     where s.event_id = e.id and s.member_id = r.member_id and s.status = 'going';
    t0 := case when had then old.in_at else coalesce(t0, e.starts_at) end;
    t1 := t0 + make_interval(secs => round(r.hours * 3600)::int);
    if t1 > now() + interval '5 minutes' then
      raise exception '% h is more time than has passed since they started.', r.hours;
    end if;
    insert into public.evt_checkins (event_id, member_id, in_at, out_at, walkup, ok_override, source, by_id, lead_reason)
    values (e.id, r.member_id, t0, t1, not signed, false, 'lead', me, why)
    on conflict (event_id, member_id) do update
      set out_at = excluded.out_at, source = 'lead', by_id = me, lead_reason = why, updated_at = now();
    insert into public.evt_hours_log (event_id, member_id, old_in, old_out, new_in, new_out, actor_id, reason)
    values (e.id, r.member_id, case when had then old.in_at end, case when had then old.out_at end, t0, t1, me, why);
  end loop;

  update public.evt_events set hours_as = p_hours_as where id = e.id;
  return public.evt_finish(e.id);
end $$;
revoke execute on function public.evt_lead_hours(uuid, jsonb, text, text) from public, anon;
grant execute on function public.evt_lead_hours(uuid, jsonb, text, text) to authenticated;
