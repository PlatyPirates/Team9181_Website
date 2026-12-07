-- Training app v3: badges (track badges, expiry, renew, manual awards), embedded
-- sections, quiz try limits, modules linked to calendar events, and alert extras
-- (parent copies, badge alerts, assigner overdue digest, "module updated").
-- Run after 0026_training_v2.sql.

do $$
begin
  if to_regclass('public.trn_assignments') is null then
    raise exception 'Run 0026_training_v2.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. Permission: manage badges and award them by hand
-- ============================================================
insert into public.trn_perms (key, label, description, grp, sort) values
  ('badges', 'Badges', 'Create badges and award or remove them by hand (e.g. training done before the portal)', 'running', 65)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

insert into public.trn_role_defaults (role_key, perm) values ('lead', 'badges') on conflict do nothing;

-- ============================================================
-- 2. Badges
-- ============================================================
create table if not exists public.trn_badges (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  description text,
  icon text not null default 'star' check (icon ~ '^[a-z_]{1,30}$'),
  color text not null default '#b45309' check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- Days a badge stays valid (safety-type certs). Null = never expires.
  valid_days int check (valid_days is null or valid_days between 1 and 3650),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.trn_tracks add column if not exists badge_id uuid references public.trn_badges(id) on delete set null;

create table if not exists public.trn_member_badges (
  member_id uuid not null references public.profiles(id) on delete cascade,
  badge_id uuid not null references public.trn_badges(id) on delete cascade,
  awarded_at timestamptz not null default now(),
  awarded_by uuid references public.profiles(id) on delete set null,
  source text not null default 'track' check (source in ('track','manual')),
  track_id uuid references public.trn_tracks(id) on delete set null,
  expires_at timestamptz,
  note text,
  notified_at timestamptz,
  primary key (member_id, badge_id)
);
create index if not exists trn_member_badges_badge on public.trn_member_badges (badge_id);

-- Award (or renew) a track's badge when every required module is completed.
-- A renewal only counts modules completed after the old badge expired.
create or replace function public.trn_award_tracks(member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  b public.trn_badges;
  have public.trn_member_badges;
begin
  for t in
    select tr.id, tr.badge_id from public.trn_tracks tr
     where tr.status = 'published' and tr.badge_id is not null
       and exists (select 1 from public.trn_track_items i where i.track_id = tr.id and i.required)
  loop
    select * into have from public.trn_member_badges where member_id = member and badge_id = t.badge_id;
    if have.member_id is not null and (have.expires_at is null or have.expires_at > now()) then continue; end if;
    if exists (
      select 1 from public.trn_track_items i
        left join public.trn_progress p on p.module_id = i.module_id and p.member_id = member
       where i.track_id = t.id and i.required
         and (p.status is distinct from 'completed'
              or (have.expires_at is not null and p.completed_at < have.expires_at))
    ) then continue; end if;
    select * into b from public.trn_badges where id = t.badge_id;
    insert into public.trn_member_badges (member_id, badge_id, awarded_at, awarded_by, source, track_id, expires_at, notified_at)
    values (member, b.id, now(), null, 'track', t.id,
            case when b.valid_days is null then null else now() + make_interval(days => b.valid_days) end, null)
    on conflict (member_id, badge_id) do update set
      awarded_at = excluded.awarded_at, awarded_by = null, source = 'track', track_id = excluded.track_id,
      expires_at = excluded.expires_at, notified_at = null, note = null;
  end loop;
end $$;
revoke execute on function public.trn_award_tracks(uuid) from public, anon, authenticated;

-- After a badge is put on a track (or the track is published), award it to
-- people who already finished. Callable by people who can manage the track.
create or replace function public.trn_backfill_track(tr uuid)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.trn_can_manage_track(tr) then raise exception 'You can''t change this track.'; end if;
  for r in select distinct p.member_id from public.trn_progress p join public.trn_track_items i on i.module_id = p.module_id
            where i.track_id = tr and p.status = 'completed' loop
    perform public.trn_award_tracks(r.member_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Manual award / removal (permission: badges).
create or replace function public.trn_award_badge(p_member uuid, p_badge uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare b public.trn_badges;
begin
  if not public.trn_can('badges') then raise exception 'You can''t award badges.'; end if;
  select * into b from public.trn_badges where id = p_badge;
  if b.id is null then raise exception 'Unknown badge.'; end if;
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') then raise exception 'Pick a person.'; end if;
  insert into public.trn_member_badges (member_id, badge_id, awarded_at, awarded_by, source, expires_at, note)
  values (p_member, p_badge, now(), auth.uid(), 'manual',
          case when b.valid_days is null then null else now() + make_interval(days => b.valid_days) end,
          nullif(left(trim(coalesce(p_note, '')), 300), ''))
  on conflict (member_id, badge_id) do update set
    awarded_at = excluded.awarded_at, awarded_by = excluded.awarded_by, source = 'manual', track_id = null,
    expires_at = excluded.expires_at, note = excluded.note, notified_at = null;
end $$;

create or replace function public.trn_remove_badge(p_member uuid, p_badge uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.trn_can('badges') then raise exception 'You can''t remove badges.'; end if;
  delete from public.trn_member_badges where member_id = p_member and badge_id = p_badge;
end $$;

-- Renew an expired badge: the track's required modules start over for this
-- member (quizzes and sign-offs count again only when redone).
create or replace function public.trn_renew_track(p_track uuid)
returns void language plpgsql security definer set search_path = public as $$
declare have public.trn_member_badges;
begin
  if not public.trn_can('take') then raise exception 'You can''t take training.'; end if;
  select mb.* into have from public.trn_member_badges mb join public.trn_tracks t on t.badge_id = mb.badge_id
   where t.id = p_track and mb.member_id = auth.uid();
  if have.member_id is null or have.expires_at is null or have.expires_at > now() + interval '30 days' then
    raise exception 'This badge doesn''t need renewing yet.';
  end if;
  update public.trn_progress p set status = 'in_progress', sections_viewed = '{}', completed_at = null,
         started_at = now(), last_section = null
    from public.trn_track_items i
   where i.track_id = p_track and i.required and p.module_id = i.module_id and p.member_id = auth.uid();
end $$;

-- Badge alerts to send (cron, service role).
create or replace function public.trn_take_badge_notices()
returns table (member_id uuid, badge_id uuid, name text, expires_at timestamptz)
language sql security definer set search_path = public as $$
  update public.trn_member_badges mb set notified_at = now()
    from public.trn_badges b
   where b.id = mb.badge_id and mb.notified_at is null
  returning mb.member_id, mb.badge_id, b.name, mb.expires_at;
$$;
revoke execute on function public.trn_take_badge_notices() from public, anon, authenticated;

-- ============================================================
-- 3. Completion: renewals only count work done since the module restarted,
--    and completing a module can award track badges.
-- ============================================================
create or replace function public.trn_recompute(member uuid, mod uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  m public.trn_modules;
  p public.trn_progress;
  content jsonb;
  views_ok boolean;
  quiz_ok boolean;
  tasks_total int;
  tasks_done int;
  tasks_waiting int;
  st text;
begin
  select * into m from public.trn_modules where id = mod;
  select * into p from public.trn_progress where member_id = member and module_id = mod;
  if m.id is null or p.member_id is null then return null; end if;
  if p.status = 'completed' then return 'completed'; end if;
  select v.content into content from public.trn_module_versions v where v.id = m.published_version_id;

  views_ok := not exists (select 1 from unnest(m.section_ids) i where not (i = any(p.sections_viewed)));

  quiz_ok := not exists (
    select 1 from jsonb_array_elements(content->'sections') s, jsonb_array_elements(s->'blocks') b
     where b->>'type' = 'quiz' and coalesce(b->>'mode', 'graded') = 'graded'
       and not exists (select 1 from public.trn_quiz_attempts a
                        where a.member_id = member and a.module_id = mod and a.block_id = b->>'id' and a.passed
                          and a.started_at >= p.started_at));

  select count(*),
         count(*) filter (where c.status = 'approved'),
         count(*) filter (where c.status = 'pending')
    into tasks_total, tasks_done, tasks_waiting
    from jsonb_array_elements(content->'sections') s, jsonb_array_elements(s->'blocks') b
    left join lateral (select status from public.trn_task_claims c
                        where c.member_id = member and c.module_id = mod and c.block_id = b->>'id'
                          and c.claimed_at >= p.started_at
                        order by c.claimed_at desc limit 1) c on true
   where b->>'type' = 'task';

  if views_ok and quiz_ok and tasks_done = tasks_total then st := 'completed';
  elsif views_ok and quiz_ok and tasks_done + tasks_waiting = tasks_total then st := 'ready';
  else st := 'in_progress';
  end if;

  update public.trn_progress set status = st,
    completed_at = case when st = 'completed' then now() else null end
   where member_id = member and module_id = mod;
  if st = 'completed' then perform public.trn_award_tracks(member); end if;
  return st;
end $$;
revoke execute on function public.trn_recompute(uuid, uuid) from public, anon, authenticated;

-- On-the-spot sign-off must create the progress row before the claim (so the
-- claim counts after started_at). Same as 0026 otherwise.
create or replace function public.trn_task_signoff(learner uuid, mod uuid, p_block text, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  if not public.trn_can_signoff(learner, mod) then raise exception 'You can''t sign off this task.'; end if;
  b := public.trn_live_block(mod, p_block);
  if b is null or b->>'type' <> 'task' then raise exception 'That task isn''t available.'; end if;
  insert into public.trn_progress (member_id, module_id, version_id)
  select learner, mod, published_version_id from public.trn_modules where id = mod
  on conflict (member_id, module_id) do nothing;
  update public.trn_task_claims set status = 'approved', decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where member_id = learner and module_id = mod and block_id = p_block and status = 'pending';
  if not found then
    insert into public.trn_task_claims (member_id, module_id, block_id, status, decided_by, decided_at, decision_note, note)
    values (learner, mod, p_block, 'approved', auth.uid(), now(), nullif(left(trim(coalesce(p_note, '')), 500), ''), 'Signed off in person');
  end if;
  return public.trn_recompute(learner, mod);
end $$;

-- Asking for sign-off again after a renewal: only claims since the module
-- (re)started count.
create or replace function public.trn_task_claim(mod uuid, p_block text, p_note text, p_evidence text)
returns text language plpgsql security definer set search_path = public as $$
declare
  b jsonb;
  last_status text;
begin
  if not public.trn_can('take') then raise exception 'You can''t take training.'; end if;
  b := public.trn_live_block(mod, p_block);
  if b is null or b->>'type' <> 'task' then raise exception 'That task isn''t available.'; end if;
  if p_evidence is not null and p_evidence !~ ('^evidence/' || mod::text || '/' || auth.uid()::text || '/[^/]{1,200}$') then
    raise exception 'That photo isn''t in the right place.';
  end if;
  if b->>'evidence' = 'required' and p_evidence is null then raise exception 'Add a photo of your work first.'; end if;
  perform public.trn_touch(mod);
  select c.status into last_status from public.trn_task_claims c, public.trn_progress p
   where c.member_id = auth.uid() and c.module_id = mod and c.block_id = p_block
     and p.member_id = c.member_id and p.module_id = mod and c.claimed_at >= p.started_at
   order by c.claimed_at desc limit 1;
  if last_status in ('pending','approved') then return public.trn_recompute(auth.uid(), mod); end if;
  insert into public.trn_task_claims (member_id, module_id, block_id, note, evidence_path)
  values (auth.uid(), mod, p_block, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_evidence);
  return public.trn_recompute(auth.uid(), mod);
end $$;

-- Award badges for tracks people already finished (safe to run again).
do $$
declare r record;
begin
  for r in select distinct member_id from public.trn_progress where status = 'completed' loop
    perform public.trn_award_tracks(r.member_id);
  end loop;
end $$;

-- ============================================================
-- 4. Quiz try limit (block field max_attempts; null = unlimited)
-- ============================================================
create or replace function public.trn_quiz_start(mod uuid, p_block text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.trn_modules;
  b jsonb;
  pool text[];
  n int;
  prev text[];
  picked text[];
  a public.trn_quiz_attempts;
  max_tries int;
  used int;
begin
  if not public.trn_can('take') then raise exception 'You can''t take training.'; end if;
  select * into m from public.trn_modules where id = mod and status = 'published';
  b := public.trn_live_block(mod, p_block);
  if m.id is null or b is null or b->>'type' <> 'quiz' then raise exception 'That quiz isn''t available.'; end if;

  select * into a from public.trn_quiz_attempts
   where member_id = auth.uid() and module_id = mod and block_id = p_block and submitted_at is null and version_id = m.published_version_id
   order by started_at desc limit 1;
  if a.id is not null then return jsonb_build_object('attempt_id', a.id, 'question_ids', to_jsonb(a.question_ids)); end if;

  max_tries := nullif(b->>'max_attempts', '')::int;
  if max_tries is not null then
    select count(*) into used from public.trn_quiz_attempts qa, public.trn_progress p
     where qa.member_id = auth.uid() and qa.module_id = mod and qa.block_id = p_block and qa.submitted_at is not null
       and p.member_id = qa.member_id and p.module_id = mod and qa.started_at >= p.started_at;
    if used >= max_tries and not exists (
      select 1 from public.trn_quiz_attempts qa where qa.member_id = auth.uid() and qa.module_id = mod and qa.block_id = p_block and qa.passed) then
      raise exception 'You''ve used all % tries. Ask a mentor to reset this quiz for you.', max_tries;
    end if;
  end if;

  select coalesce(array_agg(q->>'id' order by i), '{}') into pool from jsonb_array_elements(b->'questions') with ordinality t(q, i);
  if cardinality(pool) = 0 then raise exception 'This quiz has no questions yet.'; end if;
  n := least(cardinality(pool), greatest(1, coalesce(nullif(b->>'draw', '')::int, cardinality(pool))));
  select question_ids into prev from public.trn_quiz_attempts
   where member_id = auth.uid() and module_id = mod and block_id = p_block and submitted_at is not null
   order by submitted_at desc limit 1;

  if n = cardinality(pool) and prev is null and coalesce((b->>'shuffle')::boolean, false) is not true then
    picked := pool;
  else
    select array_agg(x) into picked from (
      select x from unnest(pool) x order by (x = any(coalesce(prev, '{}'))), random() limit n) s;
  end if;

  perform public.trn_touch(mod);
  insert into public.trn_quiz_attempts (member_id, module_id, version_id, block_id, question_ids)
  values (auth.uid(), mod, m.published_version_id, p_block, picked) returning * into a;
  return jsonb_build_object('attempt_id', a.id, 'question_ids', to_jsonb(a.question_ids));
end $$;

-- A mentor who can sign off clears a learner's tries on one quiz.
create table if not exists public.trn_quiz_resets (
  member_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  block_id text not null,
  reset_by uuid references public.profiles(id) on delete set null,
  reset_at timestamptz not null default now()
);
create or replace function public.trn_quiz_reset(learner uuid, mod uuid, p_block text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.trn_can_signoff(learner, mod) then raise exception 'You can''t reset this quiz.'; end if;
  -- Old tries stay in the history but stop counting toward the limit.
  update public.trn_quiz_attempts set started_at = started_at - interval '100 years'
   where member_id = learner and module_id = mod and block_id = p_block and not passed and submitted_at is not null;
  insert into public.trn_quiz_resets (member_id, module_id, block_id, reset_by) values (learner, mod, p_block, auth.uid());
end $$;

-- ============================================================
-- 5. Embedded sections: learners get the source section's blocks (keys stripped,
--    no quizzes / checks / tasks / nested embeds) with the content.
-- ============================================================
create or replace function public.trn_resolve_embeds(c jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('sections', coalesce((
    select jsonb_agg(s || jsonb_build_object('blocks', coalesce((
      select jsonb_agg(case when b->>'type' = 'embed' then b || coalesce((
               select jsonb_build_object('resolved', jsonb_build_object(
                        'module_title', m.title, 'module_slug', m.slug, 'section_title', es->>'title',
                        'blocks', coalesce((select jsonb_agg(eb order by k) from jsonb_array_elements(es->'blocks') with ordinality w(eb, k)
                                             where eb->>'type' not in ('quiz','check','task','embed')), '[]'::jsonb)))
                 from public.trn_modules m
                 join public.trn_module_versions v on v.id = m.published_version_id,
                 jsonb_array_elements(v.content->'sections') es
                where m.id::text = b->>'module_id' and m.status = 'published' and es->>'id' = b->>'section_id'
                limit 1), '{}'::jsonb)
             else b end order by j)
        from jsonb_array_elements(case when jsonb_typeof(s->'blocks') = 'array' then s->'blocks' else '[]' end) with ordinality u(b, j)
    ), '[]'::jsonb)) order by i)
    from jsonb_array_elements(case when jsonb_typeof(c->'sections') = 'array' then c->'sections' else '[]' end) with ordinality t(s, i)
  ), '[]'::jsonb));
$$;
revoke execute on function public.trn_resolve_embeds(jsonb) from public, anon;

create or replace function public.trn_module_content(mod uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version_id', v.id, 'version', v.version, 'published_at', v.published_at,
                            'content', public.trn_resolve_embeds(public.trn_strip_keys(v.content)))
    from public.trn_modules m join public.trn_module_versions v on v.id = m.published_version_id
   where m.id = mod and public.is_active_member()
     and (m.status = 'published' or public.trn_can_edit(m.id) or public.trn_can_publish(m.id));
$$;

-- One section of a published module, for the editor's embed picker and preview.
create or replace function public.trn_embed_section(mod uuid, p_section text)
returns jsonb language sql stable security definer set search_path = public as $$
  select (public.trn_resolve_embeds(jsonb_build_object('sections', jsonb_build_array(jsonb_build_object(
            'id', 'x', 'title', '', 'blocks', jsonb_build_array(jsonb_build_object('type', 'embed', 'id', 'x', 'module_id', mod::text, 'section_id', p_section)))))))
         #> '{sections,0,blocks,0,resolved}'
   where public.is_active_member();
$$;

-- ============================================================
-- 6. Modules linked to calendar events ("do these before the workshop")
-- ============================================================
create table if not exists public.trn_event_modules (
  event_id uuid not null references public.calendar_events(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (event_id, module_id)
);

-- ============================================================
-- 7. Alerts
-- ============================================================
-- Parents: copies of their student's new assignments and badges (opt in).
alter table public.notification_prefs add column if not exists trn_parent boolean not null default false;

-- Assigners: one overdue digest a day.
create table if not exists public.trn_digests (
  member_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  primary key (member_id, day)
);

create or replace function public.trn_take_assigner_digests()
returns table (assigner uuid, assignment_id uuid, overdue int)
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Chicago')::date;
begin
  return query
  with od as (
    select a.assigned_by as assigner, a.id as assignment_id, count(*)::int as overdue
      from public.trn_assignments a, public.trn_assignees(a.id) x
     where a.archived_at is null and a.assigned_by is not null and x.due_on is not null and x.due_on < today
       and public.trn_target_status(x.member_id, a.module_id, a.track_id) <> 'completed'
     group by a.assigned_by, a.id
  ), fresh as (
    select o.* from od o where not exists (select 1 from public.trn_digests d where d.member_id = o.assigner and d.day = today)
  ), ins as (
    insert into public.trn_digests (member_id, day) select distinct f.assigner, today from fresh f
    on conflict do nothing returning 1
  )
  select f.assigner, f.assignment_id, f.overdue from fresh f;
end $$;
revoke execute on function public.trn_take_assigner_digests() from public, anon, authenticated;

-- People who finished a module (for "module updated" alerts, service role).
create or replace function public.trn_finishers(mod uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select member_id from public.trn_progress where module_id = mod and status = 'completed';
$$;
revoke execute on function public.trn_finishers(uuid) from public, anon, authenticated;

-- ============================================================
-- 8. Row Level Security
-- ============================================================
alter table public.trn_badges enable row level security;
alter table public.trn_member_badges enable row level security;
alter table public.trn_quiz_resets enable row level security;
alter table public.trn_event_modules enable row level security;
alter table public.trn_digests enable row level security;

drop policy if exists "read badges" on public.trn_badges;
create policy "read badges" on public.trn_badges for select using (public.is_active_member());
drop policy if exists "manage badges" on public.trn_badges;
create policy "manage badges" on public.trn_badges for all
  using (public.trn_can('badges')) with check (public.trn_can('badges'));

-- Badges are public to members (shown on Profile and the Roster).
drop policy if exists "read member badges" on public.trn_member_badges;
create policy "read member badges" on public.trn_member_badges for select using (public.is_active_member());

drop policy if exists "read quiz resets" on public.trn_quiz_resets;
create policy "read quiz resets" on public.trn_quiz_resets for select using (public.trn_can_see_progress(member_id, module_id));

drop policy if exists "read event modules" on public.trn_event_modules;
create policy "read event modules" on public.trn_event_modules for select using (public.cal_can_see_event(event_id, auth.uid()));
drop policy if exists "link event modules" on public.trn_event_modules;
create policy "link event modules" on public.trn_event_modules for insert
  with check ((public.trn_can('assign') or public.trn_can('publish')) and public.cal_can_see_event(event_id, auth.uid())
              and exists (select 1 from public.trn_modules m where m.id = module_id and m.status = 'published'));
drop policy if exists "unlink event modules" on public.trn_event_modules;
create policy "unlink event modules" on public.trn_event_modules for delete
  using (public.trn_can('assign') or public.trn_can('publish'));

grant select on public.trn_badges, public.trn_member_badges, public.trn_quiz_resets, public.trn_event_modules to authenticated;
grant insert, update, delete on public.trn_badges to authenticated;
grant insert, delete on public.trn_event_modules to authenticated;

grant execute on function
  public.trn_award_badge(uuid, uuid, text), public.trn_remove_badge(uuid, uuid), public.trn_backfill_track(uuid), public.trn_renew_track(uuid),
  public.trn_quiz_reset(uuid, uuid, text), public.trn_embed_section(uuid, text), public.trn_module_content(uuid),
  public.trn_quiz_start(uuid, text), public.trn_task_signoff(uuid, uuid, text, text), public.trn_task_claim(uuid, text, text, text)
to authenticated;
