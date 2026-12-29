-- Past polls: every closed poll can be looked up again on the Team Dashboard, final totals stay right when an account is deleted,
-- and only Leads can delete a poll. Also: the bar that asks people to vote, and a phone reminder shortly before a poll closes.
-- Needs 0098 and 0106. Safe to run twice; run it again if either of those is ever run again.

-- The totals of a closed poll, saved before the first vote is lost with a deleted account: {"people": 12, "n": [7, 5]}.
-- Null means every vote is still there to count.
alter table public.dash_polls add column if not exists final jsonb;
-- Minutes before closing to remind people who haven't voted (null = no reminder), and when that went out.
alter table public.dash_polls add column if not exists nudge_mins int;
alter table public.dash_polls add column if not exists nudged_at timestamptz;

create or replace function public.dash_poll_count(p public.dash_polls)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(p.final, jsonb_build_object(
    'people', (select count(*) from public.dash_votes v where v.poll_id = p.id),
    'n', (select jsonb_agg((select count(*) from public.dash_votes v where v.poll_id = p.id and i = any (v.picks)) order by i) from generate_series(1, array_length(p.options, 1)) i)));
$$;

-- Who picked what, one list of names per answer. Only for polls that said names are shown.
create or replace function public.dash_poll_who(p_poll uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg((select coalesce(jsonb_agg(public.dash_name(v.user_id) order by public.dash_name(v.user_id)), '[]') from public.dash_votes v where v.poll_id = q.id and i = any (v.picks)) order by i)
    from public.dash_polls q, generate_series(1, array_length(q.options, 1)) i where q.id = p_poll and q.named;
$$;

-- Votes on a closed poll only go away with an account (or with the whole poll, and then there's no row left to update).
create or replace function public.dash_vote_keep()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.dash_polls p set final = public.dash_poll_count(p)
   where p.id = old.poll_id and p.final is null and (p.closed_at is not null or p.closes_at <= now());
  return old;
end $$;
drop trigger if exists dash_keep on public.dash_votes;
create trigger dash_keep before delete on public.dash_votes for each row execute function public.dash_vote_keep();

-- As in 0098, with the saved totals and who may delete.
create or replace function public.dash_poll_list(p_tv boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'closes', q.closes_at, 'over', q.over,
      'by', public.dash_name(q.by), 'mine', case when p_tv then null else to_jsonb(q.mine) end, 'run', not p_tv and (q.by = auth.uid() and public.dash_can('edit_team') or public.dash_can('edit_team')),
      'del', not p_tv and public.is_lead(),
      'people', q.c -> 'people',
      -- Counts come after your own vote, so nobody is swayed by them.
      'n', case when q.see then q.c -> 'n' end,
      'who', case when q.see and q.named and not p_tv then public.dash_poll_who(q.id) end)
    order by q.over, q.at desc), '[]')
  from (select p.*, m.picks as mine, o.over, public.dash_poll_count(p) as c, (p_tv or m.picks is not null or o.over or public.dash_can('edit_team')) as see
          from public.dash_polls p
          left join public.dash_votes m on m.poll_id = p.id and m.user_id = auth.uid()
          cross join lateral (select p.closed_at is not null or coalesce(p.closes_at <= now(), false) as over) o
         where not o.over or coalesce(p.closed_at, p.closes_at) > now() - interval '2 days'
         order by o.over, p.at desc limit 6) q;
$$;

-- Closed polls, newest first, 20 at a time. p_skip = how many are already on the screen.
create or replace function public.dash_poll_past(p_find text default '', p_skip int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('view_team');
  return (select jsonb_build_object('more', count(*) > 20, 'del', public.is_lead(), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'ended', q.ended, 'by', public.dash_name(q.by),
      'mine', (select to_jsonb(v.picks) from public.dash_votes v where v.poll_id = q.id and v.user_id = auth.uid()),
      'people', q.c -> 'people', 'n', q.c -> 'n', 'who', public.dash_poll_who(q.id)) order by q.nr) filter (where q.nr <= 20), '[]'))
    from (select x.*, public.dash_poll_count(x.p) as c, row_number() over (order by x.ended desc, x.id) as nr
            from (select p, p.*, least(p.closed_at, p.closes_at) as ended from public.dash_polls p
                   where (p.closed_at is not null or p.closes_at <= now())
                     and (trim(coalesce(p_find, '')) = '' or position(lower(trim(p_find)) in lower(p.question || ' ' || array_to_string(p.options, ' '))) > 0)
                   order by ended desc, p.id offset greatest(coalesce(p_skip, 0), 0) limit 21) x) q);
end $$;

-- p_do: close, open (again) or delete. Editors close and open; only Leads delete, because that erases the record.
create or replace function public.dash_poll_set(p_poll uuid, p_do text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_do = 'delete' then
    if not public.is_lead() then raise exception 'Only a Lead can delete a poll. You can close it instead.'; end if;
    delete from public.dash_polls where id = p_poll;
    return;
  end if;
  perform public.dash_need('edit_team');
  if p_do = 'close' then update public.dash_polls set closed_at = now() where id = p_poll and closed_at is null;
  elsif p_do = 'open' then update public.dash_polls set closed_at = null, closes_at = null, final = null where id = p_poll; end if;
end $$;

-- The open polls, for the bar on the portal home and the dashboards.
create or replace function public.dash_poll_open()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.dash_can('view_team') then (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(public.dash_poll_list()) x where not (x ->> 'over')::boolean) end;
$$;

-- As in 0098, plus "nudge": minutes before closing.
create or replace function public.dash_poll_new(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare o text[]; v uuid; q text := left(trim(coalesce(p ->> 'q', '')), 200); c timestamptz := public.dash_time(p ->> 'closes');
  nudge int := case when c is not null and p ->> 'nudge' in ('15','60','180','1440') then (p ->> 'nudge')::int end;
begin
  perform public.dash_need('edit_team');
  if q = '' then raise exception 'Write the question first.'; end if;
  o := array(select left(trim(x), 80) from jsonb_array_elements_text(p -> 'o') with ordinality e(x, n) where trim(x) <> '' order by n);
  if coalesce(array_length(o, 1), 0) not between 2 and 8 then raise exception 'Give 2 to 8 answers to pick from.'; end if;
  if c is not null and c <= now() then raise exception 'Pick a closing time that''s still ahead.'; end if;
  if (select count(*) from public.dash_polls where closed_at is null and coalesce(closes_at > now(), true)) >= 5 then raise exception 'There are 5 polls open already. Close one first.'; end if;
  insert into public.dash_polls (question, options, multi, named, closes_at, by, nudge_mins) values (q, o, coalesce((p ->> 'multi')::boolean, false), coalesce((p ->> 'named')::boolean, false), c, auth.uid(), nudge) returning id into v;
  if (p ->> 'phone')::boolean then perform public.dash_say(null, 'Quick poll: ' || q, array_to_string(o, ' / '), 'ballot_box', '#team'); end if;
  return v;
end $$;

-- ============================================================
-- The reminder before a poll closes
-- ============================================================
-- Never before half the poll's time is gone, so "1 hour before" on a 30-minute poll doesn't go out right away.
create or replace function public.dash_nudge_now(p public.dash_polls)
returns boolean language sql stable set search_path = public as $$
  select coalesce(p.nudge_mins is not null and p.nudged_at is null and p.closed_at is null and p.closes_at > now()
    and now() >= greatest(p.closes_at - make_interval(mins => p.nudge_mins), p.at + (p.closes_at - p.at) / 2), false);
$$;
create or replace function public.dash_nudge_due()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dash_polls p where public.dash_nudge_now(p));
$$;

-- As in 0098, plus the reminders.
create or replace function public.dash_send_batch(p_numbers boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o record; r jsonb := '[]'; g public.dash_pages; q public.dash_polls; ids jsonb;
begin
  perform pg_advisory_xact_lock(9181097);
  select * into g from public.dash_pages where is_team;
  for o in with d as (delete from public.dash_outbox where msg ->> 'kind' = 'say' returning *) select * from d order by id loop
    continue when o.at < now() - interval '30 minutes';   -- "go to the queue" is no use later
    r := r || jsonb_build_object('to', case when jsonb_typeof(o.msg -> 'to') = 'array' then o.msg -> 'to' else public.dash_to(g) end,
      'title', o.msg ->> 'title', 'message', o.msg ->> 'message', 'tag', o.msg ->> 'tag', 'hash', o.msg ->> 'hash', 'phone', true);
  end loop;
  -- Polls about to close: once each, only to people who haven't voted.
  for q in select * from public.dash_polls p where public.dash_nudge_now(p) loop
    update public.dash_polls set nudged_at = now() where id = q.id;
    select coalesce(jsonb_agg(u), '[]') into ids from jsonb_array_elements_text(public.dash_to(g)) u
     where not exists (select 1 from public.dash_votes v where v.poll_id = q.id and v.user_id = u::uuid);
    continue when ids = '[]';
    r := r || jsonb_build_object('to', ids, 'title', 'Vote before it closes: ' || q.question,
      'message', 'You haven''t voted yet. The poll closes ' || case when (q.closes_at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date then 'today' else to_char(q.closes_at at time zone 'America/Chicago', 'FMDay') end
        || ' at ' || to_char(q.closes_at at time zone 'America/Chicago', 'FMHH12:MI AM') || '.', 'tag', 'ballot_box', 'hash', '#team', 'phone', true);
  end loop;
  return r || public.dash_alert_batch(p_numbers);
end $$;

-- As in 0106, plus one small call to the website when a poll reminder is due. This looks every 5 minutes, inside the database.
create or replace function public.cron_tick()
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.cron_schedule;
  local_now timestamp := now() at time zone 'America/Chicago';
  h int := extract(hour from local_now);
  in_window boolean;
  due boolean;
  nightly boolean;
  push boolean;
  pull boolean;
  secret text;
begin
  select * into s from public.cron_schedule where id;
  if not found then return 'no schedule row'; end if;
  in_window := case when s.start_hour < s.end_hour then h >= s.start_hour and h < s.end_hour
                    else h >= s.start_hour or h < s.end_hour end;   -- e.g. 20 to 2 wraps past midnight
  -- 2 minutes of slack so a 5-minute tick doesn't slip a whole period.
  due := s.every_minutes > 0 and in_window and (s.last_call_at is null or now() - s.last_call_at >= make_interval(mins => s.every_minutes - 2));
  -- One run after 11 PM every night, even outside the window (Attendance auto-close).
  nightly := h = 23 and (s.last_call_at is null
                         or (s.last_call_at at time zone 'America/Chicago') < date_trunc('hour', local_now));
  push := case when s.google_push_minutes is null then due or nightly
               else s.google_push_minutes > 0 and in_window
                    and (s.google_push_at is null or now() - s.google_push_at >= make_interval(mins => s.google_push_minutes - 2)) end;
  pull := case when s.google_pull_minutes is null then due or nightly
               else s.google_pull_minutes > 0 and in_window
                    and (s.google_pull_at is null or now() - s.google_pull_at >= make_interval(mins => s.google_pull_minutes - 2)) end;
  -- A poll is about to close: the website sends that reminder and nothing else. A full run sends it too, so it isn't asked twice.
  if public.dash_nudge_due() and not nightly and (not due or public.cpu_is_lean()) then
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
    if secret is not null then
      perform net.http_post(url := s.url, headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
        body := jsonb_build_object('only_dash', true), timeout_milliseconds := 60000);
    end if;
  end if;
  if not (due or nightly) then
    push := push and exists (select 1 from public.google_calendar_links where status = 'active' and dirty);
    pull := pull and exists (select 1 from public.google_calendar_links where status = 'active' and mode = 'two_way');
    if not (push or pull) then return 'skip'; end if;
  end if;
  -- Over today's CPU budget (0035): only the nightly run goes through.
  if not nightly and public.cpu_is_lean() then return 'over budget'; end if;

  select decrypted_secret into secret from vault.decrypted_secrets where name = 'calendar_cron_secret' limit 1;
  if secret is null then return 'no secret in vault'; end if;

  update public.cron_schedule set
    last_call_at = case when due or nightly then now() else last_call_at end,
    google_push_at = case when push then now() else google_push_at end,
    google_pull_at = case when pull then now() else google_pull_at end
  where id;
  perform net.http_post(
    url := s.url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('minutes', greatest(s.every_minutes, 30), 'google_push', push, 'google_pull', pull,
                               'only_google', not (due or nightly)),
    timeout_milliseconds := 60000);
  return case when due or nightly then 'called' else 'called for google' end;
end $$;
revoke execute on function public.cron_tick() from public, anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('dash_poll_count','dash_poll_who','dash_vote_keep','dash_poll_list','dash_poll_past','dash_poll_set','dash_poll_open','dash_poll_new','dash_nudge_now','dash_nudge_due','dash_send_batch') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('dash_poll_past','dash_poll_set','dash_poll_open','dash_poll_new') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
