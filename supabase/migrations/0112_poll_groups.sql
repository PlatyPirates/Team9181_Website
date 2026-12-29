-- Polls for certain groups or people, and "started by me" / "I voted in" for past polls.
-- Needs 0111. Safe to run twice; run it again if 0098 or 0111 is ever run again.

-- Who a poll is for. Both null = the whole team. Otherwise anyone in one of the groups, or named in people.
-- aud: students, captains, subteam_leads, mentors, leads, parents, drive_team, 'sub:Mechanical' (a subteam).
alter table public.dash_polls add column if not exists aud text[];
alter table public.dash_polls add column if not exists people uuid[];

create or replace function public.dash_in_group(k text, p public.profiles)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case k
    when 'students' then p.role = 'student' when 'captains' then p.role = 'student' and p.student_title = 'team_captain' when 'subteam_leads' then p.role = 'student' and p.student_title = 'subteam_lead'
    when 'mentors' then p.role = 'mentor' when 'leads' then p.role = 'lead' when 'parents' then p.role = 'parent' when 'drive_team' then p.is_drive_team
    else k like 'sub:%' and substr(k, 5) = any (p.subteams) end, false);
$$;

-- May this person vote in it, and be reminded about it?
create or replace function public.dash_poll_asks(q public.dash_polls, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select q.aud is null and q.people is null or coalesce(uid = any (q.people), false)
    or exists (select 1 from public.profiles p, unnest(q.aud) k where p.id = uid and p.status = 'active' and public.dash_in_group(k, p));
$$;
-- May they see it? Also whoever started it, anyone who voted in it (even after leaving the group), and Leads.
create or replace function public.dash_poll_sees(q public.dash_polls, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.dash_poll_asks(q, uid) or coalesce(q.by = uid, false) or exists (select 1 from public.dash_votes v where v.poll_id = q.id and v.user_id = uid)
    or exists (select 1 from public.profiles p where p.id = uid and p.status = 'active' and p.role = 'lead');
$$;

create or replace function public.dash_group_name(k text)
returns text language sql stable security definer set search_path = public as $$
  select case k when 'students' then 'Students' when 'captains' then 'Team Captains' when 'subteam_leads' then 'Sub-Team Leads' when 'mentors' then 'Mentors' when 'leads' then 'Leads' when 'parents' then 'Parents' when 'drive_team' then 'Drive Team'
    else substr(k, 5) end;
$$;
-- "Mechanical, Drive Team, 2 people picked by name". Null for the whole team. The people aren't named, only counted.
create or replace function public.dash_poll_for(aud text[], people uuid[])
returns text language sql stable security definer set search_path = public as $$
  select case when aud is null and people is null then null else concat_ws(', ', (select string_agg(public.dash_group_name(k), ', ' order by n) from unnest(aud) with ordinality x(k, n)),
    case cardinality(people) when 0 then null when 1 then '1 person picked by name' else cardinality(people) || ' people picked by name' end) end;
$$;

-- What to pick from when starting a poll: people who can see the team page, and every group with someone in it.
create or replace function public.dash_poll_groups()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('edit_team');
  return (with who as (select p from public.profiles p where p.status = 'active' and public.dash_can('view_team', p.id)),
    ks as (select k, n from unnest(array['students','captains','subteam_leads','mentors','leads','parents','drive_team']) with ordinality x(k, n)
      union all select 'sub:' || s, 100 + row_number() over (order by s) from (select distinct unnest((p).subteams) s from who) y),
    gs as (select k, n, (select jsonb_agg((w.p).id) from who w where public.dash_in_group(k, w.p)) ids from ks)
    select jsonb_build_object('me', auth.uid(),
      'people', (select jsonb_agg(jsonb_build_object('id', (p).id, 'n', public.att_display_name(p)) order by public.att_display_name(p)) from who),
      'groups', (select coalesce(jsonb_agg(jsonb_build_object('k', k, 'n', public.dash_group_name(k), 'ids', ids) order by n), '[]') from gs where ids is not null)));
end $$;

-- ============================================================
-- The functions from 0111, now looking at who a poll is for
-- ============================================================
create or replace function public.dash_poll_list(p_tv boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'closes', q.closes_at, 'over', q.over,
      'by', public.dash_name(q.by), 'mine', case when p_tv then null else to_jsonb(q.mine) end, 'run', not p_tv and (q.by = auth.uid() and public.dash_can('edit_team') or public.dash_can('edit_team')),
      'del', not p_tv and public.is_lead(), 'asked', q.asked, 'for', public.dash_poll_for(q.aud, q.people),
      'people', q.c -> 'people',
      -- Counts come after your own vote, so nobody is swayed by them.
      'n', case when q.see then q.c -> 'n' end,
      'who', case when q.see and q.named and not p_tv then public.dash_poll_who(q.id) end)
    order by q.over, q.at desc), '[]')
  from (select p.*, m.picks as mine, o.over, public.dash_poll_count(p) as c, public.dash_poll_asks(p) as asked, row_number() over (order by o.over, p.at desc) as nr, (p_tv or m.picks is not null or o.over or public.dash_can('edit_team')) as see
          from public.dash_polls p
          left join public.dash_votes m on m.poll_id = p.id and m.user_id = auth.uid()
          cross join lateral (select p.closed_at is not null or coalesce(p.closes_at <= now(), false) as over) o
         where (not o.over or coalesce(p.closed_at, p.closes_at) > now() - interval '2 days')
           -- A TV only has whole-team polls: anyone walking by can read it.
           and case when p_tv then p.aud is null and p.people is null else public.dash_poll_sees(p) end) q
   where not q.over or q.nr <= 6;
$$;

create or replace function public.dash_poll_open()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.dash_can('view_team') then (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(public.dash_poll_list()) x where not (x ->> 'over')::boolean and (x ->> 'asked')::boolean) end;
$$;

drop function if exists public.dash_poll_past(text, int);
create or replace function public.dash_poll_past(p_find text default '', p_skip int default 0, p_only text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('view_team');
  return (select jsonb_build_object('more', count(*) > 20, 'del', public.is_lead(), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'ended', q.ended, 'by', public.dash_name(q.by),
      'mine', (select to_jsonb(v.picks) from public.dash_votes v where v.poll_id = q.id and v.user_id = auth.uid()),
      'for', public.dash_poll_for(q.aud, q.people), 'people', q.c -> 'people', 'n', q.c -> 'n', 'who', public.dash_poll_who(q.id)) order by q.nr) filter (where q.nr <= 20), '[]'))
    from (select x.*, public.dash_poll_count(x.p) as c, row_number() over (order by x.ended desc, x.id) as nr
            from (select p, p.*, least(p.closed_at, p.closes_at) as ended from public.dash_polls p
                   where (p.closed_at is not null or p.closes_at <= now()) and public.dash_poll_sees(p)
                     and case p_only when 'mine' then p.by = auth.uid() when 'voted' then exists (select 1 from public.dash_votes v where v.poll_id = p.id and v.user_id = auth.uid()) else true end
                     and (trim(coalesce(p_find, '')) = '' or position(lower(trim(p_find)) in lower(p.question || ' ' || array_to_string(p.options, ' '))) > 0)
                   order by ended desc, p.id offset greatest(coalesce(p_skip, 0), 0) limit 21) x) q);
end $$;

create or replace function public.dash_poll_new(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare o text[]; q text := left(trim(coalesce(p ->> 'q', '')), 200); c timestamptz := public.dash_time(p ->> 'closes');
  nudge int := case when c is not null and p ->> 'nudge' in ('15','60','180','1440') then (p ->> 'nudge')::int end;
  g_aud text[]; g_people uuid[]; made public.dash_polls; ids uuid[]; g public.dash_pages;
begin
  perform public.dash_need('edit_team');
  if q = '' then raise exception 'Write the question first.'; end if;
  o := array(select left(trim(x), 80) from jsonb_array_elements_text(p -> 'o') with ordinality e(x, n) where trim(x) <> '' order by n);
  if coalesce(array_length(o, 1), 0) not between 2 and 8 then raise exception 'Give 2 to 8 answers to pick from.'; end if;
  if c is not null and c <= now() then raise exception 'Pick a closing time that''s still ahead.'; end if;
  if jsonb_typeof(p -> 'aud') = 'array' then
    g_aud := array(select distinct left(x, 80) from jsonb_array_elements_text(p -> 'aud') x where x <> '' limit 40);
    g_people := array(select id from public.profiles where status = 'active' and id::text in (select jsonb_array_elements_text(case when jsonb_typeof(p -> 'people') = 'array' then p -> 'people' else '[]' end)));
    if cardinality(g_aud) = 0 and cardinality(g_people) = 0 then raise exception 'Pick at least one group or person.'; end if;
  end if;
  if (select count(*) from public.dash_polls x where x.closed_at is null and coalesce(x.closes_at > now(), true) and case when g_aud is null then x.aud is null else x.aud is not null and x.by = auth.uid() end) >= 5 then
    raise exception '%', case when g_aud is null then 'There are 5 polls open for the whole team already. Close one first.' else 'You have 5 polls open for groups or people already. Close one first.' end;
  end if;
  insert into public.dash_polls (question, options, multi, named, closes_at, by, nudge_mins, aud, people) values (q, o, coalesce((p ->> 'multi')::boolean, false), coalesce((p ->> 'named')::boolean, false), c, auth.uid(), nudge, g_aud, g_people) returning * into made;
  if g_aud is not null then
    select * into g from public.dash_pages where is_team;
    ids := array(select u::uuid from jsonb_array_elements_text(public.dash_to(g)) u where public.dash_poll_asks(made, u::uuid));
  end if;
  if (p ->> 'phone')::boolean and (ids is null or cardinality(ids) > 0) then perform public.dash_say(ids, 'Quick poll: ' || q, array_to_string(o, ' / '), 'ballot_box', '#team'); end if;
  return made.id;
end $$;

create or replace function public.dash_vote(p_poll uuid, p_picks int[])
returns void language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; k int[] := array(select distinct x from unnest(p_picks) x order by x);
begin
  perform public.dash_need('view_team');
  select * into q from public.dash_polls where id = p_poll;
  if q.id is null or not public.dash_poll_sees(q) then raise exception 'That poll was removed.'; end if;
  if q.closed_at is not null or q.closes_at <= now() then raise exception 'This poll has closed.'; end if;
  if not public.dash_poll_asks(q) then raise exception 'This poll is for a group you''re not in, so you can''t vote.'; end if;
  if coalesce(array_length(k, 1), 0) = 0 then delete from public.dash_votes where poll_id = p_poll and user_id = auth.uid(); return; end if;
  if (not q.multi and array_length(k, 1) > 1) or k[1] < 1 or k[array_length(k, 1)] > array_length(q.options, 1) then raise exception 'Pick one of the answers.'; end if;
  insert into public.dash_votes (poll_id, user_id, picks) values (p_poll, auth.uid(), k) on conflict (poll_id, user_id) do update set picks = excluded.picks, at = now();
end $$;

create or replace function public.dash_poll_set(p_poll uuid, p_do text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_do = 'delete' then
    if not public.is_lead() then raise exception 'Only a Lead can delete a poll. You can close it instead.'; end if;
    delete from public.dash_polls where id = p_poll;
    return;
  end if;
  perform public.dash_need('edit_team');
  if not exists (select 1 from public.dash_polls p where p.id = p_poll and public.dash_poll_sees(p)) then raise exception 'That poll was removed.'; end if;
  if p_do = 'close' then update public.dash_polls set closed_at = now() where id = p_poll and closed_at is null;
  elsif p_do = 'open' then update public.dash_polls set closed_at = null, closes_at = null, final = null where id = p_poll; end if;
end $$;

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
     where public.dash_poll_asks(q, u::uuid) and not exists (select 1 from public.dash_votes v where v.poll_id = q.id and v.user_id = u::uuid);
    continue when ids = '[]';
    r := r || jsonb_build_object('to', ids, 'title', 'Vote before it closes: ' || q.question,
      'message', 'You haven''t voted yet. The poll closes ' || case when (q.closes_at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date then 'today' else to_char(q.closes_at at time zone 'America/Chicago', 'FMDay') end
        || ' at ' || to_char(q.closes_at at time zone 'America/Chicago', 'FMHH12:MI AM') || '.', 'tag', 'ballot_box', 'hash', '#team', 'phone', true);
  end loop;
  return r || public.dash_alert_batch(p_numbers);
end $$;

do $$
declare f record; mine text[] := array['dash_poll_groups','dash_poll_open','dash_poll_past','dash_poll_new','dash_vote','dash_poll_set'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any (mine || array['dash_in_group','dash_poll_asks','dash_poll_sees','dash_group_name','dash_poll_for','dash_poll_list','dash_send_batch']) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (mine) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
