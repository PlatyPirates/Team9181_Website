-- Tasks: columns for notes, links and whatever else a board needs, and unticking a task puts it back exactly how it was.
-- Run after 0067. Safe to run twice.
-- If 0066 or 0067 is ever run again, run this one again after it.

-- What a task looked like just before it was finished or sent for a check:
-- {status, position, blocked_from, help_at, help_by, help_note, help_taken_by, help_taken_at}
alter table public.tsk_tasks add column if not exists was jsonb;
-- What's in the extra columns, by column: {"notes": "...", "links": [{"url", "text"}], "<column id>": value}
alter table public.tsk_tasks add column if not exists extra jsonb not null default '{}';

create or replace function public.tsk_task_before()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text := public.tsk_kind(new.status_id); k0 text;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' or new.status_id is distinct from old.status_id then
    new.status_at := now();
    if tg_op = 'UPDATE' then
      k0 := public.tsk_kind(old.status_id);
      if k not in ('review','done') then new.was := null;
      elsif k is distinct from k0 then
        new.was := jsonb_build_object('status', old.status_id, 'position', old.position, 'blocked_from', old.blocked_from, 'help_at', old.help_at, 'help_by', old.help_by,
                                      'help_note', old.help_note, 'help_taken_by', old.help_taken_by, 'help_taken_at', old.help_taken_at);
      end if;
      if k = 'blocked' and coalesce(public.tsk_kind(old.status_id), '') <> 'blocked' then new.blocked_from := old.status_id; end if;
      if k <> 'blocked' then new.blocked_from := null; end if;
    end if;
  end if;
  if k = 'done' then
    if new.closed_at is null then new.closed_at := now(); new.closed_by := auth.uid(); end if;
    new.help_at := null; new.help_by := null; new.help_note := null; new.help_taken_by := null; new.help_taken_at := null;
  else
    new.closed_at := null; new.closed_by := null;
  end if;
  return new;
end $$;

create or replace function public.tsk_cards(ids uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'n', t.number, 'board', t.board_id, 'status', t.status_id, 'title', t.title, 'priority', t.priority, 'size', t.size,
    'start', t.start_on, 'due', t.due_on, 'pos', t.position, 'status_at', t.status_at, 'closed_at', t.closed_at, 'created_by', t.created_by,
    'group', t.group_id, 'parent', t.parent_id, 'rank', t.rank, 'runs', t.parent_id is not null and public.tsk_on(t.parent_id),
    'up', (select jsonb_build_object('n', p.number, 'title', p.title) from public.tsk_tasks p where p.id = t.parent_id),
    'gname', (select jsonb_build_object('name', g.name, 'color', g.color) from public.tsk_groups g where g.id = t.group_id),
    -- every subtask under it, both levels
    'subs', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id)),
    'subs_done', (select count(*) from public.tsk_tasks x left join public.tsk_tasks p on p.id = x.parent_id where t.id in (x.parent_id, p.parent_id) and x.closed_at is not null),
    'was', t.was ->> 'status', 'extra', t.extra,
    'who', coalesce((select jsonb_agg(a.member_id order by a.is_lead desc, a.added_at) from public.tsk_assignees a where a.task_id = t.id), '[]'),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
                          from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id), '[]'),
    'done', (select count(*) from public.tsk_checklist c where c.task_id = t.id and c.done_at is not null),
    'steps', (select count(*) from public.tsk_checklist c where c.task_id = t.id),
    'comments', (select count(*) from public.tsk_comments c where c.task_id = t.id),
    'files', (select count(*) from public.tsk_attachments c where c.task_id = t.id),
    'blockers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'label', b.label, 'at', b.created_at,
                            'n', (select bt.number from public.tsk_tasks bt where bt.id = b.blocker_task_id)) order by b.created_at)
                            from public.tsk_blockers b where b.task_id = t.id and b.resolved_at is null), '[]'),
    'help', case when t.help_at is not null then jsonb_build_object('at', t.help_at, 'by', t.help_by, 'note', t.help_note, 'taker', t.help_taken_by) end
  ) order by t.position, t.number), '[]')
  from public.tsk_tasks t where t.id = any (ids);
$$;

-- Undo a tick: the task goes back to the status it had before it was finished or sent for a check, with what it was
-- waiting on and any call for help. Tasks that finishing it unblocked wait on it again, unless they've moved since.
create or replace function public.tsk_untick(p_task uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); w jsonb := t.was; k text := public.tsk_kind(t.status_id); s uuid; mgr boolean := public.tsk_runs(t); b record;
begin
  if k not in ('review','done') then return public.tsk_waiting(); end if;
  if not mgr and not public.tsk_on(p_task) then raise exception 'Only the people on this task can move it.'; end if;
  if k = 'done' then
    if not mgr and t.parent_id is null and public.tsk_first('review') is not null and (select review_required from public.tsk_boards where id = t.board_id) then
      raise exception 'Ask someone who runs this board to reopen it.';
    end if;
    if exists (select 1 from public.tsk_tasks where id = t.parent_id and closed_at is not null) then raise exception 'The task above it is finished. Reopen that one first.'; end if;
  end if;
  select id into s from public.tsk_statuses where id = (w ->> 'status')::uuid;
  -- Everything the tick changed carries the moment of the tick.
  if public.tsk_kind(s) = 'blocked' then
    update public.tsk_blockers set resolved_at = null where task_id = p_task and resolved_at = t.status_at
      and (kind <> 'task' or exists (select 1 from public.tsk_tasks o where o.id = blocker_task_id and o.closed_at is null));
    if not exists (select 1 from public.tsk_blockers where task_id = p_task and resolved_at is null) then s := (w ->> 'blocked_from')::uuid; end if;
  end if;
  if s is null or public.tsk_kind(s) is null or public.tsk_kind(s) = 'done' then s := coalesce(public.tsk_first('active'), public.tsk_first('ready')); end if;
  update public.tsk_tasks set status_id = s, position = coalesce((w ->> 'position')::double precision, public.tsk_end_pos(t.board_id, s)),
    help_at = (w ->> 'help_at')::timestamptz, help_by = (w ->> 'help_by')::uuid, help_note = w ->> 'help_note',
    help_taken_by = (w ->> 'help_taken_by')::uuid, help_taken_at = (w ->> 'help_taken_at')::timestamptz where id = p_task;
  if public.tsk_kind(s) = 'blocked' then
    update public.tsk_tasks set blocked_from = (select id from public.tsk_statuses where id = (w ->> 'blocked_from')::uuid) where id = p_task;
  end if;
  perform public.tsk_log(p_task, 'Put it back to ' || (select name from public.tsk_statuses where id = s));
  if k = 'done' then
    for b in update public.tsk_blockers x set resolved_at = null from public.tsk_tasks d
              where x.blocker_task_id = p_task and x.resolved_at = t.status_at and d.id = x.task_id and d.closed_at is null
                and (d.status_at = t.status_at or public.tsk_kind(d.status_id) = 'blocked') returning d.id loop
      if public.tsk_kind((select status_id from public.tsk_tasks where id = b.id)) <> 'blocked' and public.tsk_first('blocked') is not null then
        update public.tsk_tasks set status_id = public.tsk_first('blocked') where id = b.id;
      end if;
      perform public.tsk_log(b.id, 'Waiting on TSK-' || t.number || ' again: it was reopened');
    end loop;
  end if;
  return public.tsk_waiting();
end $$;

-- ============================================================
-- Columns
-- ============================================================
-- Every board has Notes and Links. These are the ones a board added for itself.
create table if not exists public.tsk_columns (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.tsk_boards(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 30),
  kind text not null check (kind in ('text','number','date','check','choice','links')),
  options text[] not null default '{}',  -- for 'choice'
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists tsk_columns_board on public.tsk_columns (board_id, sort);
alter table public.tsk_columns enable row level security;  -- no policies: the browser goes through the functions below
drop trigger if exists tsk_columns_ping on public.tsk_columns;
create trigger tsk_columns_ping after insert or update or delete on public.tsk_columns for each statement execute function public.tsk_ping();

create or replace function public.tsk_boot()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if not public.tsk_can('view') then return null; end if;
  perform public.tsk_ensure_boards();
  return jsonb_build_object(
    'me', me,
    'student', (select role = 'student' from public.profiles where id = me),
    'staff', public.tsk_is_staff(me),
    'subteams', (select subteams from public.profiles where id = me),
    'perms', to_jsonb(public.tsk_my_perms()),
    'season', public.tsk_season(),
    'statuses', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'kind', kind) order by sort, name) from public.tsk_statuses),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'slug', b.slug, 'name', b.name, 'kind', b.kind, 'subteam', b.subteam, 'season', b.season,
                 'color', b.color,
                 'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'color', g.color) order by g.sort, g.created_at) from public.tsk_groups g where g.board_id = b.id), '[]'),
                 'columns', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'options', x.options) order by x.sort, x.created_at) from public.tsk_columns x where x.board_id = b.id), '[]'),
                 'review', b.review_required and public.tsk_first('review') is not null, 'review_setting', b.review_required, 'staff_only', b.staff_only, 'archived', b.archived_at is not null, 'manages', public.tsk_manages(b.id),
                 'managers', coalesce((select jsonb_agg(m.member_id) from public.tsk_board_members m where m.board_id = b.id), '[]'),
                 'open', n.open, 'blocked', n.blocked, 'late', n.late, 'help', n.help) order by b.season desc, b.kind desc, b.created_at, b.name), '[]')
                 from public.tsk_boards b, lateral (
                   select count(*) as open, count(*) filter (where s.kind = 'blocked') as blocked, count(*) filter (where t.due_on < public.tsk_today()) as late,
                          count(*) filter (where t.help_at is not null) as help
                     from public.tsk_tasks t join public.tsk_statuses s on s.id = t.status_id where t.board_id = b.id and t.closed_at is null) n
                where public.tsk_sees(b.id)),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_display_name(p), 'username', p.username, 'role', p.role, 'subteams', p.subteams)
                 order by public.att_display_name(p)), '[]') from public.profiles p
                where p.status = 'active' and p.role <> 'parent' and not coalesce(p.is_alumni, false) and public.tsk_can('view', p.id)),
    'settings', (select to_jsonb(s) - 'id' - 'updated_at' from public.tsk_settings s),
    'counts', public.tsk_counts(me));
end $$;

create or replace function public.tsk_search(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.tsk_can('view') then public.tsk_cards(array(
    select t.id from public.tsk_tasks t
     where public.tsk_sees(t.board_id) and length(trim(p_q)) > 0 and (
       t.number::text = regexp_replace(lower(trim(p_q)), '^tsk-?\s*', '')
       or position(lower(trim(p_q)) in lower(t.title)) > 0 or position(lower(trim(p_q)) in lower(t.body)) > 0 or position(lower(trim(p_q)) in lower(t.extra ->> 'notes')) > 0
       or exists (select 1 from public.tsk_task_labels tl join public.tsk_labels l on l.id = tl.label_id where tl.task_id = t.id and lower(l.name) = lower(trim(p_q))))
     order by (t.closed_at is null) desc, t.updated_at desc limit 60)) end;
$$;

-- Fill in one column of a task. Null or empty clears it. Anyone working on the task can.
create or replace function public.tsk_set_extra(p_task uuid, p_col text, p_value jsonb default null)
returns int language plpgsql security definer set search_path = public as $$
declare t public.tsk_tasks := public.tsk_get(p_task); c public.tsk_columns; k text; nm text; v jsonb := p_value; x jsonb; u text;
begin
  if not public.tsk_works(p_task) then raise exception 'Only the people on this task can change that.'; end if;
  if p_col in ('notes','links') then k := case p_col when 'notes' then 'text' else 'links' end; nm := initcap(p_col);
  else
    select * into c from public.tsk_columns where id::text = p_col and board_id = t.board_id;
    if c.id is null then raise exception 'That column was removed. Reload the page.'; end if;
    k := c.kind; nm := c.name;
  end if;
  if jsonb_typeof(v) = 'null' or v in ('""', '[]', 'false') then v := null; end if;
  if v is not null then
    if k in ('text','date','choice') and jsonb_typeof(v) <> 'string' or k = 'number' and jsonb_typeof(v) <> 'number' or k = 'check' and v <> 'true' or k = 'links' and jsonb_typeof(v) <> 'array' then
      raise exception 'That doesn''t fit in %.', nm;
    end if;
    if k = 'text' then v := to_jsonb(left(trim(v #>> '{}'), 2000)); if v = '""' then v := null; end if;
    elsif k = 'date' then v := to_jsonb((v #>> '{}')::date);
    elsif k = 'choice' and not (v #>> '{}') = any (c.options) then raise exception 'That choice was removed. Reload the page.';
    elsif k = 'links' then
      if jsonb_array_length(v) > 10 then raise exception 'Ten links is the most a task can have here.'; end if;
      v := '[]';
      for x in select * from jsonb_array_elements(p_value) loop
        u := trim(coalesce(x ->> 'url', ''));
        if u !~* '^https?://[^[:space:]]+$' or length(u) > 2000 then raise exception 'Links have to be web addresses, like https://example.com.'; end if;
        v := v || jsonb_build_object('url', u, 'text', left(trim(coalesce(x ->> 'text', '')), 120));
      end loop;
    end if;
  end if;
  if v is not distinct from t.extra -> p_col then return public.tsk_waiting(); end if;
  update public.tsk_tasks set extra = case when v is null then extra - p_col else jsonb_set(extra, array[p_col], v) end where id = p_task;
  perform public.tsk_log(p_task, case when v is null then 'Cleared ' else 'Changed ' end || nm);
  return public.tsk_waiting();
end $$;

-- p: {id?, board, name, kind, options?: [text]}. A column's kind stays what it was made as.
create or replace function public.tsk_save_column(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid := (nullif(p->>'id', ''))::uuid; b uuid := (nullif(p->>'board', ''))::uuid; k text := p->>'kind'; nm text := left(trim(coalesce(p->>'name', '')), 30); opts text[];
begin
  if i is not null then
    select board_id, kind into b, k from public.tsk_columns where id = i;
    if b is null then raise exception 'That column was removed. Reload the page.'; end if;
  end if;
  perform public.tsk_need_board(b);
  if nm = '' then raise exception 'Give the column a name.'; end if;
  if lower(nm) in ('task','status','assignee','due','priority','size','notes','links') or exists (select 1 from public.tsk_columns where board_id = b and lower(trim(name)) = lower(nm) and id is distinct from i) then
    raise exception 'This board already has a column called %.', nm;
  end if;
  opts := array(select left(trim(o), 40) from jsonb_array_elements_text(coalesce(p->'options', '[]')) with ordinality q(o, n) where trim(o) <> '' group by 1 order by min(n) limit 30);
  if k = 'choice' and cardinality(opts) = 0 then raise exception 'Add at least one choice.'; end if;
  if i is null then
    if (select count(*) from public.tsk_columns where board_id = b) >= 15 then raise exception 'Fifteen extra columns is the most a board can have.'; end if;
    insert into public.tsk_columns (board_id, name, kind, options, sort)
    values (b, nm, k, opts, (select coalesce(max(sort), 0) + 10 from public.tsk_columns where board_id = b)) returning id into i;
  else
    update public.tsk_columns set name = nm, options = opts where id = i;
  end if;
  return i;
end $$;

-- What was in it goes too.
create or replace function public.tsk_delete_column(p_column uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select board_id into b from public.tsk_columns where id = p_column;
  if b is null then return; end if;
  perform public.tsk_need_board(b);
  update public.tsk_tasks set extra = extra - p_column::text where extra ? p_column::text;
  delete from public.tsk_columns where id = p_column;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('tsk_untick','tsk_set_extra','tsk_save_column','tsk_delete_column') loop
    execute format('revoke execute on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
notify pgrst, 'reload schema';
