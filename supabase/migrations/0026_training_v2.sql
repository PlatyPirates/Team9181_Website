-- Training app v2: quizzes, checks for understanding, hands-on tasks with mentor
-- sign-off, tracks, assignments with due dates, and Training alerts.
-- Run after 0025_training.sql.
--
-- Answer keys never reach learners: learners read published content through
-- trn_module_content(), which strips them, and quizzes are graded in the database.

do $$
begin
  if to_regclass('public.trn_modules') is null then
    raise exception 'Run 0025_training.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. New permissions
-- ============================================================
insert into public.trn_perms (key, label, description, grp, sort) values
  ('signoff', 'Sign off',  'Confirm hands-on tasks for learners on modules in their areas or in their subteams', 'working', 45),
  ('assign',  'Assign',    'Assign modules and tracks with due dates (in their areas, or to their own subteam)', 'working', 47)
on conflict (key) do update set label = excluded.label, description = excluded.description, grp = excluded.grp, sort = excluded.sort;

insert into public.trn_role_defaults (role_key, perm)
select r, p from (values
  ('mentor','signoff'), ('mentor_business','signoff'), ('lead_finance','signoff'), ('lead','signoff'),
  ('mentor','assign'), ('mentor_business','assign'), ('lead_finance','assign'), ('lead','assign'), ('student_leader','assign')
) as v(r, p)
on conflict do nothing;

-- ============================================================
-- 2. Learner-safe content
-- ============================================================
alter table public.trn_modules add column if not exists section_ids text[] not null default '{}';
update public.trn_modules m set section_ids = coalesce((
  select array_agg(s->>'id' order by i) from public.trn_module_versions v, jsonb_array_elements(v.content->'sections') with ordinality t(s, i)
   where v.id = m.published_version_id), '{}')
 where m.published_version_id is not null and cardinality(m.section_ids) = 0;

create or replace function public.trn_strip_q(q jsonb)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(q) <> 'object' then q else
    (q - 'explanation' - 'accepted') || jsonb_build_object('options', coalesce((
      select jsonb_agg(o - 'correct' order by i) from jsonb_array_elements(case when jsonb_typeof(q->'options') = 'array' then q->'options' else '[]' end) with ordinality t(o, i)
    ), '[]'::jsonb)) end;
$$;

create or replace function public.trn_strip_block(b jsonb)
returns jsonb language sql immutable as $$
  select case b->>'type'
    when 'quiz' then b || jsonb_build_object('questions', coalesce((
      select jsonb_agg(public.trn_strip_q(q) order by i) from jsonb_array_elements(case when jsonb_typeof(b->'questions') = 'array' then b->'questions' else '[]' end) with ordinality t(q, i)
    ), '[]'::jsonb))
    when 'check' then b || jsonb_build_object('question', public.trn_strip_q(b->'question'))
    else b end;
$$;

create or replace function public.trn_strip_keys(c jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('sections', coalesce((
    select jsonb_agg(s || jsonb_build_object('blocks', coalesce((
             select jsonb_agg(public.trn_strip_block(b) order by j)
               from jsonb_array_elements(case when jsonb_typeof(s->'blocks') = 'array' then s->'blocks' else '[]' end) with ordinality u(b, j)
           ), '[]'::jsonb)) order by i)
      from jsonb_array_elements(case when jsonb_typeof(c->'sections') = 'array' then c->'sections' else '[]' end) with ordinality t(s, i)
  ), '[]'::jsonb));
$$;

-- Published content without answer keys, for any active member.
create or replace function public.trn_module_content(mod uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version_id', v.id, 'version', v.version, 'published_at', v.published_at,
                            'content', public.trn_strip_keys(v.content))
    from public.trn_modules m join public.trn_module_versions v on v.id = m.published_version_id
   where m.id = mod and public.is_active_member()
     and (m.status = 'published' or public.trn_can_edit(m.id) or public.trn_can_publish(m.id));
$$;

-- One block of the live version (with keys), for the grading functions.
create or replace function public.trn_live_block(mod uuid, p_block text)
returns jsonb language sql stable security definer set search_path = public as $$
  select b from public.trn_modules m
    join public.trn_module_versions v on v.id = m.published_version_id,
    jsonb_array_elements(v.content->'sections') s, jsonb_array_elements(s->'blocks') b
   where m.id = mod and m.status = 'published' and b->>'id' = p_block
   limit 1;
$$;
revoke execute on function public.trn_live_block(uuid, text) from public, anon, authenticated;

-- Learners no longer read versions directly (they hold answer keys).
drop policy if exists "read versions" on public.trn_module_versions;
create policy "read versions" on public.trn_module_versions for select using (
  public.trn_can_edit(module_id) or public.trn_can_publish(module_id));

-- Publish also records the section list (used for progress percentages).
create or replace function public.trn_publish(mod uuid, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare
  d public.trn_module_drafts;
  v int;
  vid uuid;
  new_areas text[];
begin
  if not public.trn_can_publish(mod) then raise exception 'You can''t publish this module.'; end if;
  select * into d from public.trn_module_drafts where module_id = mod for update;
  if d.draft is null then raise exception 'Nothing to publish.'; end if;
  if jsonb_array_length(d.draft->'sections') = 0 then raise exception 'Add at least one section first.'; end if;
  select array_agg(x) into new_areas from jsonb_array_elements_text(coalesce(d.draft->'meta'->'areas', '[]')) x;
  if coalesce(cardinality(new_areas), 0) = 0 then raise exception 'Pick at least one area.'; end if;
  if not public.trn_area_ok(new_areas) then raise exception 'You can only publish modules in your own areas.'; end if;
  select coalesce(max(version), 0) + 1 into v from public.trn_module_versions where module_id = mod;
  insert into public.trn_module_versions (module_id, version, meta, content, note, published_by)
  values (mod, v, d.draft->'meta', jsonb_build_object('sections', d.draft->'sections'), nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid())
  returning id into vid;
  perform public.trn_apply_meta(mod, d.draft->'meta');
  update public.trn_modules set status = 'published', published_version_id = vid, published_at = now(), published_by = auth.uid(),
    review_requested_by = null, review_requested_at = null, review_note = null,
    section_ids = coalesce((select array_agg(s->>'id' order by i) from jsonb_array_elements(d.draft->'sections') with ordinality t(s, i)), '{}')
   where id = mod;
  update public.trn_module_drafts set dirty = false where module_id = mod;
  return v;
end $$;

-- ============================================================
-- 3. Quiz attempts and task claims
-- ============================================================
create table if not exists public.trn_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  version_id uuid references public.trn_module_versions(id) on delete set null,
  block_id text not null,
  question_ids text[] not null,
  answers jsonb,
  results jsonb,
  score numeric(5,2),
  passed boolean,
  started_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists trn_quiz_attempts_member on public.trn_quiz_attempts (member_id, module_id, block_id);

create table if not exists public.trn_task_claims (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  block_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','sent_back')),
  note text,
  evidence_path text,
  claimed_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_note text
);
create index if not exists trn_task_claims_member on public.trn_task_claims (member_id, module_id, block_id, claimed_at desc);
create index if not exists trn_task_claims_pending on public.trn_task_claims (status) where status = 'pending';

alter table public.trn_progress drop constraint if exists trn_progress_status_check;
alter table public.trn_progress add constraint trn_progress_status_check check (status in ('in_progress','ready','completed'));

-- Can the signed-in member sign off this learner's work on this module?
create or replace function public.trn_can_signoff(learner uuid, mod uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (learner <> auth.uid() or public.is_team_admin(auth.uid()))
     and public.trn_can('signoff') and (
       public.trn_can('all_areas')
       or exists (select 1 from public.trn_modules m where m.id = mod and m.areas && public.trn_areas_of(auth.uid()))
       or exists (select 1 from public.profiles me, public.profiles l
                   where me.id = auth.uid() and l.id = learner
                     and coalesce(me.subteams, '{}') && coalesce(l.subteams, '{}')));
$$;

-- Work out a learner's status on a module from sections viewed, graded quizzes
-- passed and tasks signed off. Completed stays completed.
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
                        where a.member_id = member and a.module_id = mod and a.block_id = b->>'id' and a.passed));

  select count(*),
         count(*) filter (where c.status = 'approved'),
         count(*) filter (where c.status = 'pending')
    into tasks_total, tasks_done, tasks_waiting
    from jsonb_array_elements(content->'sections') s, jsonb_array_elements(s->'blocks') b
    left join lateral (select status from public.trn_task_claims c
                        where c.member_id = member and c.module_id = mod and c.block_id = b->>'id'
                        order by c.claimed_at desc limit 1) c on true
   where b->>'type' = 'task';

  if views_ok and quiz_ok and tasks_done = tasks_total then st := 'completed';
  elsif views_ok and quiz_ok and tasks_done + tasks_waiting = tasks_total then st := 'ready';
  else st := 'in_progress';
  end if;

  update public.trn_progress set status = st,
    completed_at = case when st = 'completed' then now() else null end
   where member_id = member and module_id = mod;
  return st;
end $$;
revoke execute on function public.trn_recompute(uuid, uuid) from public, anon, authenticated;

-- Make sure a progress row exists (quiz or task before any section view).
create or replace function public.trn_touch(mod uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.trn_progress (member_id, module_id, version_id)
  select auth.uid(), m.id, m.published_version_id from public.trn_modules m where m.id = mod and m.status = 'published'
  on conflict (member_id, module_id) do update set last_seen_at = now();
$$;
revoke execute on function public.trn_touch(uuid) from public, anon, authenticated;

create or replace function public.trn_view_section(mod uuid, p_section text)
returns text language plpgsql security definer set search_path = public as $$
declare m public.trn_modules;
begin
  if not public.trn_can('take') then return null; end if;
  select * into m from public.trn_modules where id = mod and status = 'published';
  if m.id is null or p_section is null or not (p_section = any(m.section_ids)) then return null; end if;
  insert into public.trn_progress (member_id, module_id, version_id, last_section, sections_viewed)
  values (auth.uid(), mod, m.published_version_id, p_section, array[p_section])
  on conflict (member_id, module_id) do update set
    version_id = excluded.version_id,
    last_section = excluded.last_section,
    sections_viewed = case when p_section = any(trn_progress.sections_viewed) then trn_progress.sections_viewed
                           else trn_progress.sections_viewed || p_section end,
    last_seen_at = now();
  return public.trn_recompute(auth.uid(), mod);
end $$;

-- ---- quizzes
create or replace function public.trn_norm(t text)
returns text language sql immutable as $$
  select regexp_replace(lower(trim(coalesce(t, ''))), '\s+', ' ', 'g');
$$;

-- Grade one question; returns { id, correct, correct_options, accepted, explanation }.
create or replace function public.trn_grade_q(q jsonb, ans jsonb)
returns jsonb language plpgsql immutable as $$
declare
  kind text := coalesce(q->>'kind', 'single');
  right_ids text[];
  chosen text[];
  ok boolean := false;
begin
  select coalesce(array_agg(o->>'id'), '{}') into right_ids
    from jsonb_array_elements(case when jsonb_typeof(q->'options') = 'array' then q->'options' else '[]' end) o
   where (o->>'correct')::boolean is true;
  if kind = 'short' then
    ok := jsonb_typeof(ans) = 'string' and public.trn_norm(ans #>> '{}') <> '' and exists (
      select 1 from jsonb_array_elements_text(case when jsonb_typeof(q->'accepted') = 'array' then q->'accepted' else '[]' end) a
       where public.trn_norm(a) = public.trn_norm(ans #>> '{}'));
  elsif kind = 'multi' then
    if jsonb_typeof(ans) = 'array' then
      select coalesce(array_agg(distinct x), '{}') into chosen from jsonb_array_elements_text(ans) x;
      ok := cardinality(right_ids) > 0 and chosen @> right_ids and right_ids @> chosen;
    end if;
  else
    ok := jsonb_typeof(ans) = 'string' and (ans #>> '{}') = any(right_ids);
  end if;
  return jsonb_build_object('id', q->>'id', 'correct', ok, 'correct_options', to_jsonb(right_ids),
                            'accepted', case when kind = 'short' then q->'accepted' else null end,
                            'explanation', q->>'explanation');
end $$;

-- Start (or resume) an attempt. Draws `draw` questions from the pool, preferring
-- ones the learner didn't get last time, so every retry mixes in new questions.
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
begin
  if not public.trn_can('take') then raise exception 'You can''t take training.'; end if;
  select * into m from public.trn_modules where id = mod and status = 'published';
  b := public.trn_live_block(mod, p_block);
  if m.id is null or b is null or b->>'type' <> 'quiz' then raise exception 'That quiz isn''t available.'; end if;

  select * into a from public.trn_quiz_attempts
   where member_id = auth.uid() and module_id = mod and block_id = p_block and submitted_at is null and version_id = m.published_version_id
   order by started_at desc limit 1;
  if a.id is not null then return jsonb_build_object('attempt_id', a.id, 'question_ids', to_jsonb(a.question_ids)); end if;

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

create or replace function public.trn_quiz_submit(p_attempt uuid, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.trn_quiz_attempts;
  b jsonb;
  v_results jsonb;
  total int;
  right_n int;
  pct numeric;
  pass_pct numeric;
  ok boolean;
  st text;
begin
  select * into a from public.trn_quiz_attempts where id = p_attempt and member_id = auth.uid() for update;
  if a.id is null then raise exception 'Unknown attempt.'; end if;
  if a.submitted_at is not null then
    return jsonb_build_object('score', a.score, 'passed', a.passed, 'results', a.results);
  end if;
  b := public.trn_live_block(a.module_id, a.block_id);
  if b is null then raise exception 'This quiz changed. Start it again.'; end if;

  select coalesce(jsonb_agg(public.trn_grade_q(q, coalesce(p_answers, '{}'::jsonb)->(q->>'id')) order by array_position(a.question_ids, q->>'id')), '[]')
    into v_results
    from jsonb_array_elements(b->'questions') q
   where (q->>'id') = any(a.question_ids);
  total := jsonb_array_length(v_results);
  select count(*) into right_n from jsonb_array_elements(v_results) r where (r->>'correct')::boolean;
  pct := case when total = 0 then 0 else round(right_n * 100.0 / total, 2) end;
  pass_pct := coalesce(nullif(b->>'pass_pct', '')::numeric, 80);
  ok := coalesce(b->>'mode', 'graded') <> 'graded' or pct >= pass_pct;

  update public.trn_quiz_attempts set answers = p_answers, results = v_results, score = pct, passed = ok, submitted_at = now()
   where id = a.id;
  st := public.trn_recompute(auth.uid(), a.module_id);
  return jsonb_build_object('score', pct, 'passed', ok, 'pass_pct', pass_pct, 'results', v_results, 'status', st);
end $$;

-- Check for understanding: ungraded, nothing stored.
create or replace function public.trn_check_answer(mod uuid, p_block text, p_answer jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b jsonb;
begin
  if not public.is_active_member() then raise exception 'Sign in first.'; end if;
  b := public.trn_live_block(mod, p_block);
  if b is null or b->>'type' <> 'check' then raise exception 'That question isn''t available.'; end if;
  return public.trn_grade_q(b->'question', p_answer);
end $$;

-- ---- hands-on tasks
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
  select status into last_status from public.trn_task_claims
   where member_id = auth.uid() and module_id = mod and block_id = p_block order by claimed_at desc limit 1;
  if last_status in ('pending','approved') then return public.trn_recompute(auth.uid(), mod); end if;
  perform public.trn_touch(mod);
  insert into public.trn_task_claims (member_id, module_id, block_id, note, evidence_path)
  values (auth.uid(), mod, p_block, nullif(left(trim(coalesce(p_note, '')), 500), ''), p_evidence);
  return public.trn_recompute(auth.uid(), mod);
end $$;

create or replace function public.trn_task_decide(p_claim uuid, approve boolean, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare c public.trn_task_claims;
begin
  select * into c from public.trn_task_claims where id = p_claim for update;
  if c.id is null or not public.trn_can_signoff(c.member_id, c.module_id) then raise exception 'You can''t sign off this task.'; end if;
  if c.status <> 'pending' then raise exception 'Someone already handled this one.'; end if;
  if not approve and coalesce(trim(p_note), '') = '' then raise exception 'Say what to fix when sending it back.'; end if;
  update public.trn_task_claims set status = case when approve then 'approved' else 'sent_back' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where id = c.id;
  return public.trn_recompute(c.member_id, c.module_id);
end $$;

-- Sign off on the spot (no claim from the learner first).
create or replace function public.trn_task_signoff(learner uuid, mod uuid, p_block text, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare b jsonb;
begin
  if not public.trn_can_signoff(learner, mod) then raise exception 'You can''t sign off this task.'; end if;
  b := public.trn_live_block(mod, p_block);
  if b is null or b->>'type' <> 'task' then raise exception 'That task isn''t available.'; end if;
  update public.trn_task_claims set status = 'approved', decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
   where member_id = learner and module_id = mod and block_id = p_block and status = 'pending';
  if not found then
    insert into public.trn_progress (member_id, module_id, version_id)
    select learner, mod, published_version_id from public.trn_modules where id = mod
    on conflict (member_id, module_id) do nothing;
    insert into public.trn_task_claims (member_id, module_id, block_id, status, decided_by, decided_at, decision_note, note)
    values (learner, mod, p_block, 'approved', auth.uid(), now(), nullif(left(trim(coalesce(p_note, '')), 500), ''), 'Signed off in person');
  end if;
  return public.trn_recompute(learner, mod);
end $$;

-- Pending claims the signed-in member can sign off.
create or replace function public.trn_signoff_queue()
returns table (id uuid, member_id uuid, module_id uuid, block_id text, note text, evidence_path text, claimed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.member_id, c.module_id, c.block_id, c.note, c.evidence_path, c.claimed_at
    from public.trn_task_claims c
   where c.status = 'pending' and public.trn_can_signoff(c.member_id, c.module_id)
   order by c.claimed_at;
$$;

-- Who should hear about a claim (service role only).
create or replace function public.trn_signoff_people(learner uuid, mod uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
   where p.status = 'active' and p.id <> learner and public.trn_can('signoff', p.id)
     and (public.trn_can('all_areas', p.id)
          or exists (select 1 from public.trn_modules m where m.id = mod and m.areas && public.trn_areas_of(p.id))
          or coalesce(p.subteams, '{}') && coalesce((select subteams from public.profiles where id = learner), '{}'));
$$;
revoke execute on function public.trn_signoff_people(uuid, uuid) from public, anon, authenticated;

create or replace function public.trn_publishers(mod uuid)
returns setof uuid language sql stable security definer set search_path = public as $$
  select p.id from public.profiles p
   where p.status = 'active' and public.trn_can('publish', p.id)
     and (public.trn_can('all_areas', p.id)
          or exists (select 1 from public.trn_modules m where m.id = mod and m.areas && public.trn_areas_of(p.id)));
$$;
revoke execute on function public.trn_publishers(uuid) from public, anon, authenticated;

-- ============================================================
-- 4. Tracks
-- ============================================================
create table if not exists public.trn_tracks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  title text not null check (length(trim(title)) between 1 and 140),
  summary text,
  areas text[] not null default array['general'],
  sequential boolean not null default true,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.trn_track_items (
  track_id uuid not null references public.trn_tracks(id) on delete cascade,
  module_id uuid not null references public.trn_modules(id) on delete cascade,
  position int not null default 0,
  required boolean not null default true,
  primary key (track_id, module_id)
);
create index if not exists trn_track_items_module on public.trn_track_items (module_id);

create or replace function public.trn_can_manage_track(tr uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.trn_can('publish') and exists (select 1 from public.trn_tracks t where t.id = tr and public.trn_area_ok(t.areas));
$$;

-- ============================================================
-- 5. Assignments
-- ============================================================
create table if not exists public.trn_assignments (
  id uuid primary key default gen_random_uuid(),
  module_id uuid references public.trn_modules(id) on delete cascade,
  track_id uuid references public.trn_tracks(id) on delete cascade,
  audience_kind text not null check (audience_kind in ('member','subteam','cohort','everyone')),
  audience_value text,
  priority text not null default 'required' check (priority in ('required','recommended')),
  due_on date,
  note text,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  check ((module_id is null) <> (track_id is null))
);

-- Cohorts: all_students, new_students (portal account made in the last 6 months),
-- student_leaders (Captains + Sub-Team Leads), mentors. "everyone" = students and mentors.
create or replace function public.trn_in_audience(a public.trn_assignments, p public.profiles)
returns boolean language sql stable as $$
  select p.status = 'active' and case a.audience_kind
    when 'member' then p.id::text = a.audience_value
    when 'subteam' then p.role = 'student' and a.audience_value = any(coalesce(p.subteams, '{}'))
    when 'cohort' then case a.audience_value
      when 'all_students' then p.role = 'student'
      when 'new_students' then p.role = 'student' and p.created_at > now() - interval '6 months'
      when 'student_leaders' then p.role = 'student' and p.student_title in ('team_captain','subteam_lead')
      when 'mentors' then p.role = 'mentor'
      else false end
    when 'everyone' then p.role in ('student','mentor')
    else false end;
$$;

-- People an assignment applies to, with their own due date: people who join
-- the audience after it was made get at least 14 days.
create or replace function public.trn_assignees(p_assignment uuid)
returns table (member_id uuid, due_on date)
language sql stable security definer set search_path = public as $$
  select p.id,
         case when a.due_on is null then null
              when p.created_at > a.created_at then greatest(a.due_on, (p.created_at at time zone 'America/Chicago')::date + 14)
              else a.due_on end
    from public.trn_assignments a, public.profiles p
   where a.id = p_assignment and public.trn_in_audience(a, p);
$$;
revoke execute on function public.trn_assignees(uuid) from public, anon;

-- A learner's status on an assignment's target.
create or replace function public.trn_target_status(member uuid, p_module uuid, p_track uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when p_module is not null then coalesce((select status from public.trn_progress where member_id = member and module_id = p_module), 'not_started')
    else (select case
            when count(*) filter (where i.required) = count(*) filter (where i.required and pr.status = 'completed') and count(*) > 0 then 'completed'
            when count(pr.member_id) > 0 then 'in_progress'
            else 'not_started' end
            from public.trn_track_items i
            left join public.trn_progress pr on pr.module_id = i.module_id and pr.member_id = member
           where i.track_id = p_track)
  end;
$$;

-- Assignments for one member (self, a parent, or someone who sees progress).
create or replace function public.trn_assigned_to(uid uuid default auth.uid())
returns table (assignment_id uuid, module_id uuid, track_id uuid, priority text, due_on date, note text, assigned_by uuid, created_at timestamptz, status text)
language sql stable security definer set search_path = public as $$
  select a.id, a.module_id, a.track_id, a.priority,
         (select x.due_on from public.trn_assignees(a.id) x where x.member_id = uid),
         a.note, a.assigned_by, a.created_at, public.trn_target_status(uid, a.module_id, a.track_id)
    from public.trn_assignments a, public.profiles p
   where p.id = uid and a.archived_at is null and public.trn_in_audience(a, p)
     and (uid = auth.uid() or public.is_guardian_of(uid) or public.trn_can('progress'));
$$;

-- Everyone on one assignment and where they are (the assigner, or See progress).
create or replace function public.trn_assignment_status(p_assignment uuid)
returns table (member_id uuid, due_on date, status text)
language sql stable security definer set search_path = public as $$
  select x.member_id, x.due_on, public.trn_target_status(x.member_id, a.module_id, a.track_id)
    from public.trn_assignments a, public.trn_assignees(a.id) x
   where a.id = p_assignment
     and (a.assigned_by = auth.uid() or public.trn_can('all_areas')
          or (public.trn_can('progress') and (
                (a.module_id is not null and exists (select 1 from public.trn_modules m where m.id = a.module_id and public.trn_area_ok(m.areas)))
             or (a.track_id is not null and exists (select 1 from public.trn_tracks t where t.id = a.track_id and public.trn_area_ok(t.areas))))));
$$;

create or replace function public.trn_assign(p_module uuid, p_track uuid, p_kind text, p_value text, p_priority text, p_due date, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  areas text[];
  me public.profiles;
  ok boolean;
  new_id uuid;
begin
  if not public.trn_can('assign') then raise exception 'You can''t assign training.'; end if;
  if (p_module is null) = (p_track is null) then raise exception 'Pick a module or a track.'; end if;
  if p_module is not null then
    select m.areas into areas from public.trn_modules m where m.id = p_module and m.status = 'published';
  else
    select t.areas into areas from public.trn_tracks t where t.id = p_track and t.status = 'published';
  end if;
  if areas is null then raise exception 'Only published modules and tracks can be assigned.'; end if;
  if p_kind not in ('member','subteam','cohort','everyone') then raise exception 'Pick who it''s for.'; end if;
  if p_kind = 'member' and not exists (select 1 from public.profiles where id::text = p_value and status = 'active') then
    raise exception 'Pick a person.';
  end if;
  if p_kind = 'cohort' and coalesce(p_value, '') not in ('all_students','new_students','student_leaders','mentors') then
    raise exception 'Pick a group.';
  end if;
  if p_kind = 'subteam' and coalesce(trim(p_value), '') = '' then raise exception 'Pick a subteam.'; end if;

  select * into me from public.profiles where id = auth.uid();
  -- Students (Captains, Sub-Team Leads) assign only to their own subteam.
  ok := (me.role <> 'student' and public.trn_area_ok(areas))
     or (p_kind = 'subteam' and p_value = any(coalesce(me.subteams, '{}')))
     or (p_kind = 'member' and exists (select 1 from public.profiles l where l.id::text = p_value
                                        and coalesce(l.subteams, '{}') && coalesce(me.subteams, '{}')));
  if not ok then raise exception 'You can assign in your own areas, or to your own subteam.'; end if;

  insert into public.trn_assignments (module_id, track_id, audience_kind, audience_value, priority, due_on, note, assigned_by)
  values (p_module, p_track, p_kind, case when p_kind = 'everyone' then null else p_value end,
          case when p_priority = 'recommended' then 'recommended' else 'required' end, p_due,
          nullif(left(trim(coalesce(p_note, '')), 500), ''), auth.uid())
  returning id into new_id;
  return new_id;
end $$;

-- ============================================================
-- 6. Alerts
-- ============================================================
alter table public.notification_prefs add column if not exists trn_email boolean not null default true;
alter table public.notification_prefs add column if not exists trn_push boolean not null default true;

create table if not exists public.trn_notices (
  member_id uuid not null references public.profiles(id) on delete cascade,
  assignment_id uuid not null references public.trn_assignments(id) on delete cascade,
  kind text not null check (kind in ('due_soon','overdue')),
  sent_at timestamptz not null default now(),
  primary key (member_id, assignment_id, kind)
);

-- Due-soon (3 days) and overdue (then weekly) notices to send now; records them.
-- Service role only (called by the cron route).
create or replace function public.trn_take_due_notices()
returns table (member_id uuid, assignment_id uuid, kind text, due_on date)
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/Chicago')::date;
begin
  return query
  with cand as (
    select x.member_id, a.id as assignment_id, x.due_on,
           case when x.due_on < today then 'overdue' else 'due_soon' end as kind
      from public.trn_assignments a, public.trn_assignees(a.id) x
     where a.archived_at is null and x.due_on is not null and x.due_on <= today + 3
       and public.trn_target_status(x.member_id, a.module_id, a.track_id) <> 'completed'
  ), todo as (
    select c.* from cand c
     left join public.trn_notices n on n.member_id = c.member_id and n.assignment_id = c.assignment_id and n.kind = c.kind
     where n.member_id is null or (c.kind = 'overdue' and n.sent_at < now() - interval '7 days')
  ), ins as (
    insert into public.trn_notices (member_id, assignment_id, kind)
    select t.member_id, t.assignment_id, t.kind from todo t
    on conflict on constraint trn_notices_pkey do update set sent_at = now()
    returning trn_notices.member_id, trn_notices.assignment_id, trn_notices.kind
  )
  select t.member_id, t.assignment_id, t.kind, t.due_on from todo t;
end $$;
revoke execute on function public.trn_take_due_notices() from public, anon, authenticated;

-- ============================================================
-- 7. Row Level Security
-- ============================================================
alter table public.trn_quiz_attempts enable row level security;
alter table public.trn_task_claims enable row level security;
alter table public.trn_tracks enable row level security;
alter table public.trn_track_items enable row level security;
alter table public.trn_assignments enable row level security;
alter table public.trn_notices enable row level security;

drop policy if exists "read attempts" on public.trn_quiz_attempts;
create policy "read attempts" on public.trn_quiz_attempts for select using (public.trn_can_see_progress(member_id, module_id));
drop policy if exists "read claims" on public.trn_task_claims;
create policy "read claims" on public.trn_task_claims for select using (public.trn_can_see_progress(member_id, module_id) or public.trn_can_signoff(member_id, module_id));

drop policy if exists "read tracks" on public.trn_tracks;
create policy "read tracks" on public.trn_tracks for select using (
  (status = 'published' and public.is_active_member()) or (public.trn_can('publish') and public.trn_area_ok(areas)));
drop policy if exists "add tracks" on public.trn_tracks;
create policy "add tracks" on public.trn_tracks for insert with check (public.trn_can('publish') and public.trn_area_ok(areas));
drop policy if exists "edit tracks" on public.trn_tracks;
create policy "edit tracks" on public.trn_tracks for update
  using (public.trn_can('publish') and public.trn_area_ok(areas)) with check (public.trn_can('publish') and public.trn_area_ok(areas));
drop policy if exists "remove tracks" on public.trn_tracks;
create policy "remove tracks" on public.trn_tracks for delete using (public.trn_can('publish') and public.trn_area_ok(areas));

drop policy if exists "read track items" on public.trn_track_items;
create policy "read track items" on public.trn_track_items for select using (
  exists (select 1 from public.trn_tracks t where t.id = track_id));
drop policy if exists "edit track items" on public.trn_track_items;
create policy "edit track items" on public.trn_track_items for all
  using (public.trn_can_manage_track(track_id)) with check (public.trn_can_manage_track(track_id));

drop policy if exists "read assignments" on public.trn_assignments;
create policy "read assignments" on public.trn_assignments for select using (public.is_active_member());
drop policy if exists "archive assignments" on public.trn_assignments;
create policy "archive assignments" on public.trn_assignments for update
  using (assigned_by = auth.uid() or public.trn_can('all_areas'))
  with check (assigned_by = auth.uid() or public.trn_can('all_areas'));

grant select on public.trn_quiz_attempts, public.trn_task_claims, public.trn_assignments to authenticated;
grant select, insert, update, delete on public.trn_tracks, public.trn_track_items to authenticated;
grant update (archived_at, due_on, note, priority) on public.trn_assignments to authenticated;

grant execute on function
  public.trn_module_content(uuid), public.trn_can_signoff(uuid, uuid), public.trn_view_section(uuid, text),
  public.trn_quiz_start(uuid, text), public.trn_quiz_submit(uuid, jsonb), public.trn_check_answer(uuid, text, jsonb),
  public.trn_task_claim(uuid, text, text, text), public.trn_task_decide(uuid, boolean, text), public.trn_task_signoff(uuid, uuid, text, text),
  public.trn_signoff_queue(), public.trn_can_manage_track(uuid), public.trn_assignees(uuid), public.trn_target_status(uuid, uuid, uuid),
  public.trn_assigned_to(uuid), public.trn_assignment_status(uuid),
  public.trn_assign(uuid, uuid, text, text, text, date, text)
to authenticated;

-- ============================================================
-- 8. Evidence photos: only the learner, people who see their progress, and
--    people who can sign off read them.
--    evidence/{module_id}/{member_id}/{uuid}-{filename}
-- ============================================================
create or replace function public.trn_evidence_ok(object_name text, writing boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select split_part(object_name, '/', 1) = 'evidence'
     and split_part(object_name, '/', 2) ~ '^[0-9a-f-]{36}$'
     and split_part(object_name, '/', 3) ~ '^[0-9a-f-]{36}$'
     and case when writing then split_part(object_name, '/', 3)::uuid = auth.uid() and public.trn_can('take')
              else public.trn_can_see_progress(split_part(object_name, '/', 3)::uuid, split_part(object_name, '/', 2)::uuid)
                   or public.trn_can_signoff(split_part(object_name, '/', 3)::uuid, split_part(object_name, '/', 2)::uuid) end;
$$;

drop policy if exists "training read" on storage.objects;
create policy "training read" on storage.objects for select to authenticated using (
  bucket_id = 'training' and (
    (split_part(name, '/', 1) <> 'evidence' and public.is_active_member())
    or public.trn_evidence_ok(name, false)));
drop policy if exists "training upload" on storage.objects;
create policy "training upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'training' and (
    public.trn_can_edit(public.funding_path_id(name, 'modules'))
    or public.trn_evidence_ok(name, true)));
