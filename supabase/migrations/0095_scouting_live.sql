-- Competition: Nexus's last answer, kept here so every screen and both copies of the site (Vercel and the NAS) share it.
-- Nexus can also send it the moment something changes; open screens then hear about it right away.
-- Run after 0094. Safe to run twice. If 0077 is ever run again, run this one again after it.

create table if not exists public.sct_live (
  event_id uuid primary key references public.sct_events(id) on delete cascade,
  key text not null,
  live jsonb not null,
  got_at timestamptz not null default now(),
  pushed_at timestamptz
);
alter table public.sct_live enable row level security;
revoke all on public.sct_live from public, anon, authenticated;
grant all on public.sct_live to service_role;

-- As in 0077, plus the answer we already have for that event. Times are in milliseconds.
create or replace function public.sct_live_event()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', e.id, 'key', e.k, 'live', l.live, 'got', (extract(epoch from l.got_at) * 1000)::bigint, 'pushed', (extract(epoch from l.pushed_at) * 1000)::bigint)
  from (select id, case when code ~* '^demo' then lower(code) else extract(year from starts_on)::int || lower(code) end as k
    from public.sct_events
    where active and code is not null and (code ~* '^demo' or (now() at time zone 'America/Chicago')::date between starts_on - 1 and coalesce(ends_on, starts_on) + 1)) e
  left join public.sct_live l on l.event_id = e.id and l.key = e.k;
$$;

-- Answers can arrive out of order, so an older one never replaces a newer one. A ping (with no data in it) follows what Nexus sent.
create or replace function public.sct_live_save(p_event uuid, p_key text, p_live jsonb, p_pushed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.sct_live as l (event_id, key, live, pushed_at) values (p_event, p_key, p_live, case when p_pushed then now() end)
  on conflict (event_id) do update set key = excluded.key, got_at = now(), pushed_at = coalesce(excluded.pushed_at, l.pushed_at),
    live = case when l.key = excluded.key and (l.live->>'asOf')::bigint > (excluded.live->>'asOf')::bigint then l.live else excluded.live end;
  if p_pushed then
    begin
      perform realtime.send(jsonb_build_object('at', extract(epoch from now())), 'live', 'scouting-live', false);
    exception when others then null;
    end;
  end if;
end $$;

-- What a screen asks for after a ping. The same thing /api/scouting/live tells anyone.
create or replace function public.sct_live_now()
returns jsonb language sql stable security definer set search_path = public as $$ select public.sct_live_event()->'live'; $$;

revoke execute on function public.sct_live_save(uuid, text, jsonb, boolean), public.sct_live_now() from public, anon, authenticated;
grant execute on function public.sct_live_save(uuid, text, jsonb, boolean) to service_role;
grant execute on function public.sct_live_now() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
