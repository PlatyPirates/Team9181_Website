-- Quick polls: a picture or a date on an answer, and how a poll is laid out (a list, tiles, big pictures or small buttons).
-- Needs 0124 and 0129. Safe to run twice; run it again, last, if 0098, 0106, 0111, 0112, 0124 or 0129 is ever run again.

-- What an answer has besides its words, under its number: {"1": {"img": "pics/<poll>/<random>-pizza.jpg", "d": "2027-01-09T14:00"}}.
-- d is a day, with or without a time, as the clock on the wall says it.
alter table public.dash_polls add column if not exists extra jsonb not null default '{}';
-- Null = tiles when an answer has a picture or a date, otherwise a list.
alter table public.dash_polls add column if not exists look text;

create or replace function public.dash_poll_look(k text)
returns text language sql immutable as $$ select case when k in ('list','tiles','big','chips') then k end $$;

-- The picture and date of an answer, checked. A picture has to be one that was added for this poll.
create or replace function public.dash_poll_bits(p_poll uuid, x jsonb)
returns jsonb language plpgsql stable set search_path = public as $$
declare d text := nullif(x ->> 'd', ''); img text := nullif(x ->> 'img', '');
begin
  if d is not null then
    if d !~ '^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$' then raise exception 'That date doesn''t look right.'; end if;
    begin perform d::timestamp; exception when others then raise exception 'That date doesn''t look right.'; end;
  end if;
  if img is not null and (img not like 'pics/' || p_poll || '/%' or img ~ '\.\.' or length(img) > 400) then raise exception 'That picture can''t be used. Add it again.'; end if;
  return jsonb_strip_nulls(jsonb_build_object('img', img, 'd', d));
end $$;
-- An answer's words. A date without any gets its own: "Sat, Jan 9, 2:00 PM". lib/dashboard.ts (dayWords) writes it the same way.
create or replace function public.dash_poll_word(x jsonb)
returns text language sql stable set search_path = public as $$
  select case when trim(coalesce(x ->> 't', '')) <> '' then left(trim(x ->> 't'), 80)
    when x ->> 'd' ~ '^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$' then to_char((x ->> 'd')::timestamp, 'Dy, Mon FMDD' || case when x ->> 'd' like '%T%' then ', FMHH12:MI AM' else '' end)
    else '' end;
$$;

-- ============================================================
-- The functions from 0112 and 0129, plus pictures, dates and the layout
-- ============================================================
create or replace function public.dash_poll_shot(q public.dash_polls)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('q', q.question, 'people', c -> 'people',
      'o', (select jsonb_agg(jsonb_build_object('id', id, 't', t, 'n', c -> 'n' -> (i::int - 1)) || coalesce(q.extra -> id::text, '{}') order by i) from unnest(public.dash_poll_ids(q), q.options) with ordinality x(id, t, i)))
    from (select public.dash_poll_count(q) as c) a;
$$;

drop function if exists public.dash_poll_apply(public.dash_polls, text, text[], int[], boolean, text);
create or replace function public.dash_poll_apply(q public.dash_polls, n_q text, n_o text[], n_ids int[], n_x jsonb, p_ok boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o_ids int[] := public.dash_poll_ids(q); c jsonb := public.dash_poll_count(q); was jsonb := public.dash_poll_shot(q);
  lose jsonb; m jsonb; f jsonb; f_n jsonb; gone int; back int; made public.dash_polls;
begin
  if n_q = q.question and n_o = q.options and n_ids = o_ids and n_x = q.extra then return jsonb_build_object('same', true); end if;
  select jsonb_agg(jsonb_build_object('t', t, 'n', (c -> 'n' ->> (i::int - 1))::int) order by i) into lose
    from unnest(o_ids, q.options) with ordinality x(id, t, i) where id <> all (n_ids) and (c -> 'n' ->> (i::int - 1))::int > 0;
  if lose is not null and not coalesce(p_ok, false) then return jsonb_build_object('lose', lose); end if;

  insert into public.dash_lost_votes (poll_id, user_id, opt, label, voted_at)
    select q.id, v.user_id, x.id, x.t, v.at from public.dash_votes v, unnest(o_ids, q.options) with ordinality x(id, t, i)
     where v.poll_id = q.id and x.i = any (v.picks) and x.id <> all (n_ids);
  -- {person: their picks, as places in the new list}
  select jsonb_object_agg(user_id, picks) into m from (
    select user_id, jsonb_agg(array_position(n_ids, id) order by array_position(n_ids, id)) picks from (
      select v.user_id, o_ids[k] as id from public.dash_votes v, unnest(v.picks) k where v.poll_id = q.id and o_ids[k] = any (n_ids)
      union select l.user_id, l.opt from public.dash_lost_votes l where l.poll_id = q.id and l.opt = any (n_ids)) a group by user_id) b;
  m := coalesce(m, '{}');
  select jsonb_agg(coalesce((c -> 'n' ->> (array_position(o_ids, id) - 1))::int, 0) + (select count(*) from public.dash_lost_votes l where l.poll_id = q.id and l.opt = id) order by i)
    into f_n from unnest(n_ids) with ordinality x(id, i);

  delete from public.dash_votes v where v.poll_id = q.id and not m ? v.user_id::text;
  get diagnostics gone = row_count;
  update public.dash_votes v set picks = array(select x::int from jsonb_array_elements_text(m -> v.user_id::text) x) where v.poll_id = q.id;
  insert into public.dash_votes (poll_id, user_id, picks, at)
    select q.id, l.user_id, array(select x::int from jsonb_array_elements_text(m -> l.user_id::text) x), min(l.voted_at) from public.dash_lost_votes l
     where l.poll_id = q.id and l.opt = any (n_ids) and not exists (select 1 from public.dash_votes v where v.poll_id = q.id and v.user_id = l.user_id) group by l.user_id;
  get diagnostics back = row_count;
  delete from public.dash_lost_votes where poll_id = q.id and opt = any (n_ids);

  -- Saved totals (0111) include votes of deleted accounts, so they're carried over instead of counted again.
  if q.final is not null then
    f := jsonb_build_object('n', f_n, 'people', case when q.multi then (q.final ->> 'people')::int - gone + back else (select sum(x::int) from jsonb_array_elements_text(f_n) x) end);
  end if;
  update public.dash_polls set question = n_q, options = n_o, opt_ids = n_ids, extra = n_x, rev = q.rev + 1, edited_at = now(), final = f where id = q.id returning * into made;
  insert into public.dash_poll_edits (poll_id, rev, edited_by, before_jsonb, after_jsonb, note) values (q.id, made.rev, auth.uid(), was, public.dash_poll_shot(made), p_note);
  return jsonb_build_object('done', true);
end $$;

create or replace function public.dash_poll_edit(p_poll uuid, p jsonb, p_rev int, p_ok boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; n_q text := left(trim(coalesce(p ->> 'q', '')), 200); n_o text[]; n_ids int[]; o_ids int[]; n_x jsonb; n_look text; r jsonb; top int; bad text;
begin
  perform public.dash_need('edit_team');
  select * into q from public.dash_polls where id = p_poll for update;
  if q.id is null or not public.dash_poll_sees(q) then raise exception 'That poll was removed.'; end if;
  if (q.closed_at is not null or q.closes_at <= now()) and not public.is_lead() then raise exception 'This poll has closed. Only a Lead can change it now.'; end if;
  if p_rev is distinct from q.rev then raise exception 'Someone else just changed this poll. Close this and open it again to see their change.'; end if;
  if n_q = '' then raise exception 'Write the question first.'; end if;
  if jsonb_typeof(p -> 'o') is distinct from 'array' then raise exception 'Give 2 to 8 answers to pick from.'; end if;

  o_ids := public.dash_poll_ids(q);
  -- A new answer never gets the number of one that was taken off, or old votes could land on it.
  select greatest((select max(x) from unnest(o_ids) x), (select max((x ->> 'id')::int) from public.dash_poll_edits e, jsonb_array_elements((e.before_jsonb -> 'o') || (e.after_jsonb -> 'o')) x where e.poll_id = q.id)) into top;
  select array_agg(t order by i), array_agg(coalesce(id, top + nr) order by i), coalesce(jsonb_object_agg(coalesce(id, top + nr), x) filter (where x <> '{}'), '{}') into n_o, n_ids, n_x from (
    select public.dash_poll_word(x) as t, public.dash_poll_bits(p_poll, x) as x, (x ->> 'id')::int as id, i, (row_number() over (partition by x ->> 'id' is null order by i))::int as nr
      from jsonb_array_elements(p -> 'o') with ordinality y(x, i) where public.dash_poll_word(x) <> '' or x ->> 'id' is not null or x ->> 'img' is not null) z;
  if coalesce(array_length(n_o, 1), 0) not between 2 and 8 then raise exception 'Give 2 to 8 answers to pick from.'; end if;
  if exists (select 1 from unnest(n_o) t where t is null or t = '') then raise exception 'An answer is empty. Write something or pick a date, or remove it.'; end if;
  if exists (select 1 from jsonb_array_elements(p -> 'o') x where x ->> 'id' is not null and (x ->> 'id')::int <> all (o_ids))
    or (select count(distinct x) from unnest(n_ids) x) <> array_length(n_ids, 1) then raise exception 'Those answers don''t match the poll. Close this and open it again.'; end if;

  -- Giving an answer the words (and date) of another one would hand its votes over without anyone noticing. The same words on two days are two answers.
  with was as (select id, lower(t) || '|' || coalesce(q.extra -> id::text ->> 'd', '') as k from unnest(o_ids, q.options) x(id, t)),
    now as (select id, t, lower(t) || '|' || coalesce(n_x -> id::text ->> 'd', '') as k from unnest(n_ids, n_o) x(id, t))
  select n.t into bad from now n join was w using (id) where n.k <> w.k and exists (select 1 from was o where o.id <> n.id and o.k = n.k) limit 1;
  if bad is not null then raise exception '"%" was already another answer. To move answers, use the arrows, so each vote stays with its answer.', bad; end if;
  with was as (select id, lower(t) || '|' || coalesce(q.extra -> id::text ->> 'd', '') as k from unnest(o_ids, q.options) x(id, t)),
    now as (select id, t, lower(t) || '|' || coalesce(n_x -> id::text ->> 'd', '') as k from unnest(n_ids, n_o) x(id, t))
  select n.t into bad from now n left join was w using (id) where n.k is distinct from w.k and exists (select 1 from now o where o.id <> n.id and o.k = n.k) limit 1;
  if bad is not null then raise exception '"%" is there twice.', bad; end if;
  r := public.dash_poll_apply(q, n_q, n_o, n_ids, n_x, p_ok, null);
  -- How it looks isn't part of what was asked, so changing only that doesn't mark the poll as edited.
  n_look := case when p ? 'look' then public.dash_poll_look(p ->> 'look') else q.look end;
  if not r ? 'lose' and n_look is distinct from q.look then
    update public.dash_polls set look = n_look where id = q.id;
    r := r - 'same' || jsonb_build_object('looks', true);
  end if;
  return r;
end $$;

create or replace function public.dash_poll_revert(p_poll uuid, p_to int, p_rev int, p_ok boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; s jsonb;
begin
  if not public.is_lead() then raise exception 'Only a Lead can put an earlier version back.'; end if;
  select * into q from public.dash_polls where id = p_poll for update;
  if q.id is null then raise exception 'That poll was removed.'; end if;
  if p_rev is distinct from q.rev then raise exception 'Someone else just changed this poll. Close this and open it again to see their change.'; end if;
  select case when p_to = 0 then e.before_jsonb else e.after_jsonb end into s from public.dash_poll_edits e where e.poll_id = q.id and e.rev = greatest(p_to, 1);
  if s is null then raise exception 'That version isn''t there.'; end if;
  return public.dash_poll_apply(q, s ->> 'q', array(select x ->> 't' from jsonb_array_elements(s -> 'o') with ordinality y(x, i) order by i),
    array(select (x ->> 'id')::int from jsonb_array_elements(s -> 'o') with ordinality y(x, i) order by i),
    (select coalesce(jsonb_object_agg(x ->> 'id', x - 'id' - 't' - 'n') filter (where x - 'id' - 't' - 'n' <> '{}'), '{}') from jsonb_array_elements(s -> 'o') x), p_ok, 'Went back to version ' || p_to + 1);
end $$;

create or replace function public.dash_poll_list(p_tv boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'closes', q.closes_at, 'over', q.over,
      'by', public.dash_name(q.by), 'mine', case when p_tv then null else to_jsonb(q.mine) end, 'run', not p_tv and (q.by = auth.uid() and public.dash_can('edit_team') or public.dash_can('edit_team')),
      'del', not p_tv and public.is_lead(), 'asked', q.asked, 'for', public.dash_poll_for(q.aud, q.people),
      'rev', q.rev, 'ids', to_jsonb(q.ids), 'look', q.look, 'x', (select jsonb_agg(coalesce(q.extra -> u::text, '{}') order by i) from unnest(q.ids) with ordinality y(u, i)), 'edited', q.edited_at, 'edit', not p_tv and public.dash_can('edit_team') and (not q.over or public.is_lead()),
      'lost', case when not p_tv then (select jsonb_agg(l.label order by l.opt) from public.dash_lost_votes l where l.poll_id = q.id and l.user_id = auth.uid()) end,
      'people', q.c -> 'people',
      -- Counts come after your own vote, so nobody is swayed by them.
      'n', case when q.see then q.c -> 'n' end,
      'who', case when q.see and q.named and not p_tv then public.dash_poll_who(q.id) end)
    order by q.over, q.at desc), '[]')
  from (select p.*, m.picks as mine, o.over, public.dash_poll_ids(p) as ids, public.dash_poll_count(p) as c, public.dash_poll_asks(p) as asked, row_number() over (order by o.over, p.at desc) as nr, (p_tv or m.picks is not null or o.over or public.dash_can('edit_team')) as see
          from public.dash_polls p
          left join public.dash_votes m on m.poll_id = p.id and m.user_id = auth.uid()
          cross join lateral (select p.closed_at is not null or coalesce(p.closes_at <= now(), false) as over) o
         where (not o.over or coalesce(p.closed_at, p.closes_at) > now() - interval '2 days')
           -- A TV only has whole-team polls: anyone walking by can read it.
           and case when p_tv then p.aud is null and p.people is null else public.dash_poll_sees(p) end) q
   where not q.over or q.nr <= 6;
$$;

create or replace function public.dash_poll_past(p_find text default '', p_skip int default 0, p_only text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('view_team');
  return (select jsonb_build_object('more', count(*) > 20, 'del', public.is_lead(), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'ended', q.ended, 'by', public.dash_name(q.by),
      'rev', q.rev, 'ids', to_jsonb(public.dash_poll_ids(q.p)), 'look', q.look, 'x', (select jsonb_agg(coalesce(q.extra -> u::text, '{}') order by i) from unnest(public.dash_poll_ids(q.p)) with ordinality y(u, i)), 'edited', q.edited_at, 'edit', public.is_lead() and public.dash_can('edit_team'),
      'lost', (select jsonb_agg(l.label order by l.opt) from public.dash_lost_votes l where l.poll_id = q.id and l.user_id = auth.uid()),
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
declare v uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid()); ans jsonb; o text[]; bits jsonb; q text := left(trim(coalesce(p ->> 'q', '')), 200); c timestamptz := public.dash_time(p ->> 'closes');
  nudge int := case when c is not null and p ->> 'nudge' in ('15','60','180','1440') then (p ->> 'nudge')::int end;
  g_aud text[]; g_people uuid[]; made public.dash_polls; ids uuid[]; g public.dash_pages;
begin
  perform public.dash_need('edit_team');
  if q = '' then raise exception 'Write the question first.'; end if;
  -- An answer is {"t": "Pizza", "d": "2027-01-09T14:00", "img": "pics/…"}, or just its words from a page opened before this.
  ans := (select jsonb_agg(x order by n) from (select case when jsonb_typeof(x) = 'string' then jsonb_build_object('t', x) else x end as x, n from jsonb_array_elements(p -> 'o') with ordinality e(x, n)) y where public.dash_poll_word(x) <> '' or x ->> 'img' is not null);
  select array_agg(public.dash_poll_word(x) order by n), coalesce(jsonb_object_agg(n, public.dash_poll_bits(v, x)) filter (where public.dash_poll_bits(v, x) <> '{}'), '{}') into o, bits from jsonb_array_elements(ans) with ordinality e(x, n);
  if '' = any (o) then raise exception 'Every picture needs a few words or a date with it.'; end if;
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
  insert into public.dash_polls (id, extra, look, question, options, multi, named, closes_at, by, nudge_mins, aud, people) values (v, bits, public.dash_poll_look(p ->> 'look'), q, o, coalesce((p ->> 'multi')::boolean, false), coalesce((p ->> 'named')::boolean, false), c, auth.uid(), nudge, g_aud, g_people) returning * into made;
  if g_aud is not null then
    select * into g from public.dash_pages where is_team;
    ids := array(select u::uuid from jsonb_array_elements_text(public.dash_to(g)) u where public.dash_poll_asks(made, u::uuid));
  end if;
  if (p ->> 'phone')::boolean and (ids is null or cardinality(ids) > 0) then perform public.dash_say(ids, 'Quick poll: ' || q, array_to_string(o, ' / '), 'ballot_box', '#team'); end if;
  return made.id;
end $$;

-- ============================================================
-- Pictures: kept in Google Drive like other uploads (0089). Path: pics/<poll>/<random>-<name>
-- ============================================================
-- A new poll's pictures go up just before the poll itself, so adding is also fine while there's no poll by that id.
create or replace function public.dash_pic_ok(p_name text, p_op text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare v uuid := public.funding_path_id(p_name, 'pics'); q public.dash_polls;
begin
  if v is null then return false; end if;
  select * into q from public.dash_polls where id = v;
  return case p_op when 'select' then q.id is not null and public.dash_can('view_team') and public.dash_poll_sees(q)
    when 'insert' then public.dash_can('edit_team') and (q.id is null or public.dash_poll_sees(q)) else false end;   -- the website deletes them with the poll
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('polls', 'polls', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into public.file_rules (bucket, max_bytes, mime_types) values ('polls', 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (bucket) do update set max_bytes = excluded.max_bytes, mime_types = excluded.mime_types;
alter table public.app_files drop constraint if exists app_files_bucket_check;
alter table public.app_files add constraint app_files_bucket_check check (bucket in ('training','funding','purchases','finance','checklists','polls'));
drop policy if exists "polls read" on storage.objects;
create policy "polls read" on storage.objects for select to authenticated using (bucket_id = 'polls' and public.dash_pic_ok(name, 'select'));
drop policy if exists "polls upload" on storage.objects;
create policy "polls upload" on storage.objects for insert to authenticated with check (bucket_id = 'polls' and public.dash_pic_ok(name, 'insert'));

-- These four are as in 0124, plus the 'polls' bucket.
create or replace function public.file_can(p_bucket text, p_name text, p_op text)
returns boolean language sql stable security invoker set search_path = public as $$
  select coalesce(p_op in ('select', 'insert', 'delete') and case p_bucket
    when 'avatars' then public.can_edit_profile(public.avatar_owner(p_name))

    when 'funding' then case p_op
      when 'select' then public.funding_can_view_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('view'))
      when 'insert' then public.funding_can_edit_item(public.funding_path_id(p_name, 'items'))
        or (public.funding_path_id(p_name, 'funders') is not null and public.funding_can('manage_funders'))
      else public.funding_can('delete') end

    when 'finance' then case p_op
      when 'select' then public.fin_can_see_expense(public.funding_path_id(p_name, 'receipts'))
      else public.fin_can_attach_expense(public.funding_path_id(p_name, 'receipts')) end

    when 'purchases' then case p_op
      when 'select' then public.pur_can_see(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and (public.pur_can('order') or public.pur_can('view_all')))
        or (public.funding_path_id(p_name, 'vendors') is not null and (public.pur_can('order') or public.pur_can('manage_vendors')))
      else public.pur_can_attach(public.funding_path_id(p_name, 'requests'))
        or (public.funding_path_id(p_name, 'orders') is not null and public.pur_can('order'))
        or (public.funding_path_id(p_name, 'vendors') is not null and public.pur_can('manage_vendors')) end

    when 'training' then case p_op
      when 'select' then (split_part(p_name, '/', 1) <> 'evidence' and public.is_active_member())
        or public.trn_evidence_ok(p_name, false)
      when 'insert' then public.trn_can_edit(public.funding_path_id(p_name, 'modules'))
        or public.trn_evidence_ok(p_name, true)
      else public.trn_can_edit(public.funding_path_id(p_name, 'modules')) end

    when 'attendance' then (storage.foldername(p_name))[1] = auth.uid()::text

    when 'inventory' then case p_op
      when 'select' then public.inv_can('open_app')
      when 'insert' then public.inv_can('edit_parts') or public.inv_can('request_edits') or public.inv_can('add_parts')
      else public.inv_can('edit_parts') end

    when 'checklists' then case p_op
      when 'select' then public.chk_sees_item(public.funding_path_id(p_name, 'items'))
      when 'insert' then public.chk_ticks_id(public.funding_path_id(p_name, 'items'))
      else false end   -- the website deletes them, after chk_remove_photo or chk_delete_list

    when 'tasks' then case p_op
      when 'select' then public.tsk_sees_task(public.funding_path_id(p_name, 'tasks'))
      when 'insert' then public.tsk_works(public.funding_path_id(p_name, 'tasks'))
      else false end

    when 'scouting' then case p_op
      when 'select' then public.sct_file_ok(p_name, false)
      when 'insert' then public.sct_file_ok(p_name, true)
      else false end

    when 'polls' then public.dash_pic_ok(p_name, p_op)

    when 'documentation' then public.doc_file_can(p_name, p_op)

    else false end, false);
$$;

create or replace function public.app_file_place(p_bucket text, p_path text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when p_bucket = 'training' and p_path like 'modules/%' then
      (select jsonb_build_object('who', 'open', 'grp', 'training/' || m.id, 'dirs', jsonb_build_array('Training', m.title)) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'modules'))
    when p_bucket = 'training' and p_path like 'evidence/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'training/evidence', 'dirs', jsonb_build_array('Training', 'Hands-on task photos')) from public.trn_modules m where m.id = public.funding_path_id(p_path, 'evidence'))
    when p_bucket = 'funding' and p_path like 'items/%' then
      -- The private folder is open to more people than a confidential record is.
      (select jsonb_build_object('who', case when i.confidential then 'team' else 'some' end, 'grp', 'funding/' || i.id, 'dirs', jsonb_build_array('Grants & Sponsors', i.season, f.name || ' - ' || i.title))
         from public.funding_items i join public.funders f on f.id = i.funder_id where i.id = public.funding_path_id(p_path, 'items'))
    when p_bucket = 'funding' and p_path like 'funders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'funding/logos', 'dirs', jsonb_build_array('Grants & Sponsors', 'Logos')) from public.funders f where f.id = public.funding_path_id(p_path, 'funders'))
    -- Purchases and Finances: money and names, so always the private folder. 'pre' goes in front of the file's name in
    -- Drive, because a folder full of IMG_1234.jpg is no use to anyone.
    when p_bucket = 'purchases' and p_path like 'requests/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/' || r.id, 'dirs', jsonb_build_array('Purchases', coalesce(r.season, public.fin_season_for(current_date)), 'P-' || lpad(r.num::text, greatest(4, length(r.num::text)), '0') || ' ' || r.title))
         from public.pur_requests r where r.id = public.funding_path_id(p_path, 'requests'))
    when p_bucket = 'purchases' and p_path like 'orders/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/orders/' || public.fin_season_for(o.placed_on), 'dirs', jsonb_build_array('Purchases', public.fin_season_for(o.placed_on), 'Orders'),
          'pre', concat_ws(' ', o.placed_on, v.name, o.order_no))
         from public.pur_orders o left join public.pur_vendors v on v.id = o.vendor_id where o.id = public.funding_path_id(p_path, 'orders'))
    when p_bucket = 'purchases' and p_path like 'vendors/%' then
      -- A merged vendor is gone, but the certificate can still be in use.
      (select jsonb_build_object('who', 'some', 'grp', 'purchases/vendors', 'dirs', jsonb_build_array('Purchases', 'Tax certificates'), 'pre', (select v.name from public.pur_vendors v where v.id = x.id))
         from (select public.funding_path_id(p_path, 'vendors') as id) x where x.id is not null)
    when p_bucket = 'finance' and p_path like 'receipts/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'finance/' || e.season, 'dirs', jsonb_build_array('Finances', e.season, 'Receipts'), 'pre', concat_ws(' ', e.spent_on, coalesce(nullif(trim(e.vendor), ''), left(e.description, 60))))
         from public.fin_expenses e where e.id = public.funding_path_id(p_path, 'receipts'))
    when p_bucket = 'checklists' and p_path like 'items/%' then
      (select jsonb_build_object('who', 'some', 'grp', 'checklists/' || l.id, 'dirs', jsonb_build_array('Checklists', l.title), 'pre', i.title)
         from public.chk_items i join public.chk_lists l on l.id = i.list_id where i.id = public.funding_path_id(p_path, 'items'))
    when p_bucket = 'polls' and public.funding_path_id(p_path, 'pics') is not null then jsonb_build_object('who', 'some', 'grp', 'polls', 'dirs', jsonb_build_array('Quick polls'))
  end;
$$;

create or replace function public.app_file_check(p_bucket text, p_path text, p_mime text, p_size bigint)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_bucket not in ('training','funding','purchases','finance','checklists','polls') or p_path ~ '\.\.' or length(p_path) > 400 or not public.file_can(p_bucket, p_path, 'insert') then 'You can''t add files here.'
    when p_size <= 0 then 'That file is empty.'
    when p_size > r.max_bytes then 'That file is too big. The limit is ' || r.max_bytes / 1048576 || ' MB.'
    when cardinality(r.mime_types) > 0 and not p_mime = any (r.mime_types) then 'That kind of file can''t be added here.'
  end from (select 1) one left join public.file_rules r on r.bucket = p_bucket;
$$;

create or replace function public.app_old_files(p_skip text[], p_limit int)
returns table (bucket text, path text) language sql stable security definer set search_path = public as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('training','funding','purchases','finance','checklists','polls') and o.created_at < now() - interval '2 hours' and not (o.bucket_id || '/' || o.name) = any (p_skip)
     and public.app_file_place(o.bucket_id, o.name) is not null
   order by o.created_at limit p_limit;
$$;

-- ============================================================
-- Who may call what
-- ============================================================
do $$
declare f record; mine text[] := array['dash_poll_edit','dash_poll_revert','dash_poll_past','dash_poll_new','dash_pic_ok'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any (mine || array['dash_poll_look','dash_poll_bits','dash_poll_word','dash_poll_shot','dash_poll_apply','dash_poll_list']) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (mine) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
