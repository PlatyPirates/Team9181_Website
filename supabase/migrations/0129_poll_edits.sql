-- Change a quick poll after it started: the question, and the answers (reword, add, remove, move). Every change is kept with who made it,
-- everyone sees that it was edited, and Leads can put an earlier version back.
-- Needs 0112. Safe to run twice; run it again if 0098, 0106, 0111 or 0112 is ever run again.

-- Each answer has a number that stays with it, whatever happens to its words or place. Null = 1, 2, 3… as the poll started.
alter table public.dash_polls add column if not exists opt_ids int[];
-- How many times it was changed. Votes say which one they were looking at, so nobody votes on an old list of answers.
alter table public.dash_polls add column if not exists rev int not null default 0;
alter table public.dash_polls add column if not exists edited_at timestamptz;

-- before and after: {"q": "Lunch?", "o": [{"id": 1, "t": "Pizza", "n": 4}], "people": 7}. n = votes at that moment.
-- Only numbers, never who voted for what: most polls promise that names aren't shown, and that goes for Leads too.
create table if not exists public.dash_poll_edits (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.dash_polls(id) on delete cascade,
  rev int not null,                            -- the version this change made. 0 is the poll as it started
  edited_by uuid references public.profiles(id) on delete set null,
  edited_at timestamptz not null default now(),
  before_jsonb jsonb not null,
  after_jsonb jsonb not null,
  note text,                                   -- "Went back to version 1"
  unique (poll_id, rev)
);
-- Votes for an answer that was taken off. The voter is told, and the vote comes back if the answer does, unless they voted again meanwhile.
create table if not exists public.dash_lost_votes (
  poll_id uuid not null references public.dash_polls(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  opt int not null,
  label text not null,
  voted_at timestamptz not null,
  primary key (poll_id, user_id, opt)
);

create or replace function public.dash_poll_ids(q public.dash_polls)
returns int[] language sql immutable set search_path = public as $$
  select coalesce(q.opt_ids, array(select generate_series(1, array_length(q.options, 1))));
$$;
create or replace function public.dash_poll_shot(q public.dash_polls)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('q', q.question, 'people', c -> 'people',
      'o', (select jsonb_agg(jsonb_build_object('id', id, 't', t, 'n', c -> 'n' -> (i::int - 1)) order by i) from unnest(public.dash_poll_ids(q), q.options) with ordinality x(id, t, i)))
    from (select public.dash_poll_count(q) as c) a;
$$;

-- Makes the change, for both an edit and going back. Votes follow their answer's number. If some would be dropped it changes nothing and
-- answers {"lose": [{"t": "Tacos", "n": 3}]}, until it's called with p_ok. q must be locked (for update) by whoever calls this.
create or replace function public.dash_poll_apply(q public.dash_polls, n_q text, n_o text[], n_ids int[], p_ok boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o_ids int[] := public.dash_poll_ids(q); c jsonb := public.dash_poll_count(q); was jsonb := public.dash_poll_shot(q);
  lose jsonb; m jsonb; f jsonb; f_n jsonb; gone int; back int; made public.dash_polls;
begin
  if n_q = q.question and n_o = q.options and n_ids = o_ids then return jsonb_build_object('same', true); end if;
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
  update public.dash_polls set question = n_q, options = n_o, opt_ids = n_ids, rev = q.rev + 1, edited_at = now(), final = f where id = q.id returning * into made;
  insert into public.dash_poll_edits (poll_id, rev, edited_by, before_jsonb, after_jsonb, note) values (q.id, made.rev, auth.uid(), was, public.dash_poll_shot(made), p_note);
  return jsonb_build_object('done', true);
end $$;

-- p: {"q": "Lunch?", "o": [{"id": 1, "t": "Pizza"}, {"id": null, "t": "Salad"}]}, every answer in its new order. p_rev: the version they were looking at.
create or replace function public.dash_poll_edit(p_poll uuid, p jsonb, p_rev int, p_ok boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; n_q text := left(trim(coalesce(p ->> 'q', '')), 200); n_o text[]; n_ids int[]; o_ids int[]; top int; bad text;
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
  select array_agg(t order by i), array_agg(coalesce(id, top + nr) order by i) into n_o, n_ids from (
    select left(trim(x ->> 't'), 80) as t, (x ->> 'id')::int as id, i, (row_number() over (partition by x ->> 'id' is null order by i))::int as nr
      from jsonb_array_elements(p -> 'o') with ordinality y(x, i) where trim(coalesce(x ->> 't', '')) <> '' or x ->> 'id' is not null) z;
  if coalesce(array_length(n_o, 1), 0) not between 2 and 8 then raise exception 'Give 2 to 8 answers to pick from.'; end if;
  if exists (select 1 from unnest(n_o) t where t is null or t = '') then raise exception 'An answer is empty. Write something, or remove it.'; end if;
  if exists (select 1 from jsonb_array_elements(p -> 'o') x where x ->> 'id' is not null and (x ->> 'id')::int <> all (o_ids))
    or (select count(distinct x) from unnest(n_ids) x) <> array_length(n_ids, 1) then raise exception 'Those answers don''t match the poll. Close this and open it again.'; end if;

  -- Giving an answer the words of another one would hand its votes over without anyone noticing.
  select t into bad from unnest(n_ids, n_o) x(id, t) where id = any (o_ids) and lower(t) <> lower(q.options[array_position(o_ids, id)])
     and exists (select 1 from unnest(o_ids, q.options) w(id, t) where w.id <> x.id and lower(w.t) = lower(x.t)) limit 1;
  if bad is not null then raise exception '"%" was already another answer. To move answers, use the arrows, so each vote stays with its answer.', bad; end if;
  select t into bad from unnest(n_ids, n_o) x(id, t) where exists (select 1 from unnest(n_ids, n_o) w(id, t) where w.id <> x.id and lower(w.t) = lower(x.t))
     and lower(t) is distinct from lower(q.options[array_position(o_ids, id)]) limit 1;
  if bad is not null then raise exception '"%" is there twice.', bad; end if;
  return public.dash_poll_apply(q, n_q, n_o, n_ids, p_ok, null);
end $$;

-- Every version, newest change first. Leads only.
create or replace function public.dash_poll_history(p_poll uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q public.dash_polls;
begin
  if not public.is_lead() then raise exception 'Only a Lead can see what a poll said before.'; end if;
  select * into q from public.dash_polls where id = p_poll;
  if q.id is null then raise exception 'That poll was removed.'; end if;
  return jsonb_build_object('rev', q.rev, 'at', q.at, 'by', (select public.dash_name(x.by) from public.dash_polls x where x.id = p_poll), 'edits', (select coalesce(jsonb_agg(jsonb_build_object(
    'rev', e.rev, 'at', e.edited_at, 'by', public.dash_name(e.edited_by), 'note', e.note, 'before', e.before_jsonb, 'after', e.after_jsonb) order by e.rev desc), '[]') from public.dash_poll_edits e where e.poll_id = q.id));
end $$;

-- Puts a version back (0 = as it started). That's a change too, so it gets its own line in the history and can be undone the same way.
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
    array(select (x ->> 'id')::int from jsonb_array_elements(s -> 'o') with ordinality y(x, i) order by i), p_ok, 'Went back to version ' || p_to + 1);
end $$;

-- What the latest change was, for everyone who can see the poll. No names and no numbers: the results may still be hidden from them.
create or replace function public.dash_poll_change(p_poll uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q public.dash_polls;
begin
  perform public.dash_need('view_team');
  select * into q from public.dash_polls where id = p_poll;
  if q.id is null or not public.dash_poll_sees(q) then raise exception 'That poll was removed.'; end if;
  return (select jsonb_build_object('at', e.edited_at,
      'before', jsonb_build_object('q', e.before_jsonb -> 'q', 'o', (select jsonb_agg(x - 'n' order by i) from jsonb_array_elements(e.before_jsonb -> 'o') with ordinality y(x, i))),
      'after', jsonb_build_object('q', e.after_jsonb -> 'q', 'o', (select jsonb_agg(x - 'n' order by i) from jsonb_array_elements(e.after_jsonb -> 'o') with ordinality y(x, i))))
    from public.dash_poll_edits e where e.poll_id = q.id order by e.rev desc limit 1);
end $$;

-- ============================================================
-- The functions from 0112, plus what was edited
-- ============================================================
create or replace function public.dash_poll_list(p_tv boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'closes', q.closes_at, 'over', q.over,
      'by', public.dash_name(q.by), 'mine', case when p_tv then null else to_jsonb(q.mine) end, 'run', not p_tv and (q.by = auth.uid() and public.dash_can('edit_team') or public.dash_can('edit_team')),
      'del', not p_tv and public.is_lead(), 'asked', q.asked, 'for', public.dash_poll_for(q.aud, q.people),
      'rev', q.rev, 'ids', to_jsonb(q.ids), 'edited', q.edited_at, 'edit', not p_tv and public.dash_can('edit_team') and (not q.over or public.is_lead()),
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

-- Someone whose only vote was for an answer that's gone still sees the poll, also when it's for a group they've left.
create or replace function public.dash_poll_sees(q public.dash_polls, uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.dash_poll_asks(q, uid) or coalesce(q.by = uid, false) or exists (select 1 from public.dash_votes v where v.poll_id = q.id and v.user_id = uid)
    or exists (select 1 from public.dash_lost_votes l where l.poll_id = q.id and l.user_id = uid)
    or exists (select 1 from public.profiles p where p.id = uid and p.status = 'active' and p.role = 'lead');
$$;

create or replace function public.dash_poll_past(p_find text default '', p_skip int default 0, p_only text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.dash_need('view_team');
  return (select jsonb_build_object('more', count(*) > 20, 'del', public.is_lead(), 'rows', coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id, 'q', q.question, 'o', to_jsonb(q.options), 'multi', q.multi, 'named', q.named, 'at', q.at, 'ended', q.ended, 'by', public.dash_name(q.by),
      'rev', q.rev, 'ids', to_jsonb(public.dash_poll_ids(q.p)), 'edited', q.edited_at, 'edit', public.is_lead() and public.dash_can('edit_team'),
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

-- As in 0112, but a vote says which version of the poll it's for. Without one (a page opened before this) it only counts on a poll nobody changed.
drop function if exists public.dash_vote(uuid, int[]);
create or replace function public.dash_vote(p_poll uuid, p_picks int[], p_rev int default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.dash_polls; k int[] := array(select distinct x from unnest(p_picks) x order by x);
begin
  perform public.dash_need('view_team');
  -- Waits for a change that's being saved right now.
  select * into q from public.dash_polls where id = p_poll for share;
  if q.id is null or not public.dash_poll_sees(q) then raise exception 'That poll was removed.'; end if;
  if q.closed_at is not null or q.closes_at <= now() then raise exception 'This poll has closed.'; end if;
  if not public.dash_poll_asks(q) then raise exception 'This poll is for a group you''re not in, so you can''t vote.'; end if;
  if coalesce(p_rev, 0) <> q.rev then raise exception 'This poll was just changed, so your vote wasn''t counted. Check the answers and vote again.'; end if;
  if coalesce(array_length(k, 1), 0) > 0 and ((not q.multi and array_length(k, 1) > 1) or k[1] < 1 or k[array_length(k, 1)] > array_length(q.options, 1)) then raise exception 'Pick one of the answers.'; end if;
  -- They've decided again, so an old vote for an answer that was taken off never comes back.
  delete from public.dash_lost_votes where poll_id = p_poll and user_id = auth.uid();
  if coalesce(array_length(k, 1), 0) = 0 then delete from public.dash_votes where poll_id = p_poll and user_id = auth.uid(); return; end if;
  insert into public.dash_votes (poll_id, user_id, picks) values (p_poll, auth.uid(), k) on conflict (poll_id, user_id) do update set picks = excluded.picks, at = now();
end $$;

-- ============================================================
-- Who may read and call what
-- ============================================================
do $$
declare t text; f record; mine text[] := array['dash_poll_edit','dash_poll_history','dash_poll_revert','dash_poll_change','dash_poll_past','dash_vote'];
begin
  foreach t in array array['dash_poll_edits','dash_lost_votes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = any (mine || array['dash_poll_ids','dash_poll_shot','dash_poll_apply','dash_poll_sees','dash_poll_list']) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (mine) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
