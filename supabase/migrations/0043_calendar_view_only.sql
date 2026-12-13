-- Calendar view-only switch (2026-12-13). Run after 0042. Safe to run more than once.
-- A Lead turns it on under Admin > Site & server usage to save server time: members can
-- still see the calendar, but nobody except Leads can add, edit or delete events,
-- approve requests, RSVP or comment. Background jobs (service role) keep working.

alter table public.calendar_settings
  add column if not exists view_only boolean not null default false;

create or replace function public.calendar_view_only_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'authenticated'
     and coalesce((select s.view_only from public.calendar_settings s where s.id), false)
     and not public.is_lead() then
    raise exception 'The calendar is view-only right now. Ask a Lead if something needs changing.'
      using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['calendar_events', 'calendar_event_groups', 'calendar_event_exceptions', 'calendar_rsvps', 'calendar_comments'] loop
    execute format('drop trigger if exists calendar_view_only_guard on public.%I', t);
    execute format('create trigger calendar_view_only_guard before insert or update or delete on public.%I
                    for each row execute function public.calendar_view_only_guard()', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
