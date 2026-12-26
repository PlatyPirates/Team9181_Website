-- Documentation app, v1.1: the engineering notebook, words inside PDFs and Office files, asking for a doc,
-- check-by reminders, and docs attached to tasks, training, parts and events.
-- See design_Docs/Documentation App Design.md and DOCUMENTATION-SETUP.md.
-- Run after 0085. Safe to run more than once. If 0084 is ever run again, run this file again after it
-- (it replaces doc_row, doc_label, doc_ingest, doc_home, doc_inbox_count and doc_log_search).

do $$
begin
  if to_regclass('public.doc_items') is null or to_regprocedure('public.settings_scope()') is null then
    raise exception 'Run 0084_documentation.sql and 0085_settings.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. New columns and tables
-- ============================================================
alter table public.doc_items add column if not exists day date;               -- notebook entries: the day the work was done
alter table public.doc_items add column if not exists reminded_on date;       -- when its owner was last told it's past its date
create index if not exists doc_items_notebook on public.doc_items (day desc) where type = 'notebook';
create index if not exists doc_items_due on public.doc_items (check_by) where check_by is not null;

-- Searches that found nothing are kept too, so the Wanted list can say how often people looked.
alter table public.doc_searches add column if not exists found boolean not null default true;

alter table public.notification_prefs add column if not exists doc_email boolean not null default true;
alter table public.notification_prefs add column if not exists doc_push boolean not null default true;

-- A doc somebody looked for and didn't find.
create table if not exists public.doc_wants (
  id uuid primary key default gen_random_uuid(),
  q text not null check (length(trim(q)) between 3 and 80),
  key text not null,                       -- q in lower case with single spaces, so the same ask counts once
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  item_id uuid references public.doc_items(id) on delete set null,   -- the doc that answered it
  task int                                 -- the number of a task made for it
);
create unique index if not exists doc_wants_open on public.doc_wants (key) where closed_at is null;
create table if not exists public.doc_want_people (
  want_id uuid not null references public.doc_wants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (want_id, user_id)
);

-- A doc attached to something in another app. What it's attached to can be deleted there, so this only shows what still exists.
create table if not exists public.doc_uses (
  item_id uuid not null references public.doc_items(id) on delete cascade,
  app text not null check (app in ('task','training','part','event')),
  ref uuid not null,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (item_id, app, ref)
);
create index if not exists doc_uses_ref on public.doc_uses (app, ref);

-- Alerts waiting to go out (lib/docs-notify.ts sends them).
create table if not exists public.doc_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('due','ready')),
  item_id uuid not null references public.doc_items(id) on delete cascade,
  message text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 2. Changes to v1's functions
-- ============================================================
create or replace function public.doc_row(i public.doc_items)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', i.id, 'code', i.code, 'kind', i.kind, 'mime', i.mime, 'title', i.title, 'name', i.name, 'summary', i.summary, 'type', i.type, 'season', i.season,
    'subteam', i.subteam, 'url', i.url, 'drive', i.drive_id, 'topics', coalesce((select jsonb_agg(t.topic_id) from public.doc_item_topics t where t.item_id = i.id), '[]'),
    'owner', public.doc_name(i.owner_id), 'changed', i.changed_at, 'by', i.changed_by, 'checked', i.checked_at, 'check_by', i.check_by, 'replaced', i.replaced_by is not null,
    'pinned', i.pinned, 'day', i.day, 'star', exists (select 1 from public.doc_stars s where s.item_id = i.id and s.user_id = auth.uid()));
$$;

-- Files whose words can be read: Google's own, PDFs, and Word, Excel, PowerPoint and text files up to 25 MB.
create or replace function public.doc_readable(p_mime text, p_name text, p_size bigint)
returns boolean language sql immutable as $$
  select p_mime in ('application/vnd.google-apps.document', 'application/vnd.google-apps.spreadsheet', 'application/vnd.google-apps.presentation')
    or (coalesce(p_size, 0) between 1 and 26214400 and (p_mime = 'application/pdf' or coalesce(p_name, '') ~* '\.(pdf|docx|xlsx|pptx|txt|md|csv)$'));
$$;

create or replace function public.doc_ingest(p jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare x record; spot public.doc_spot; f public.doc_folders; k text; i public.doc_items; m public.evt_media; ev uuid; n int := 0; readable boolean; touched uuid[] := '{}';
begin
  for x in select * from jsonb_to_recordset(p) as r(id text, name text, mime text, size bigint, parent text, md5 text, link text, taken timestamp, width int, height int, seconds int, created timestamptz, modified timestamptz, who text) loop
    spot := public.doc_place(x.parent);
    select * into f from public.doc_folders where id = (spot).rule;
    k := case when x.mime ~ '^(image|video)/' then 'media' else 'drive' end;
    if f.id is null or (f.feeds = 'media' and k = 'drive') or x.mime in ('application/vnd.google-apps.shortcut', 'application/vnd.google-apps.folder')
       or x.name ~* '^(~\$|\.|desktop\.ini$|thumbs\.db$)' then
      update public.doc_items set gone_at = coalesce(gone_at, now()) where drive_id = x.id;
      continue;
    end if;
    readable := public.doc_readable(x.mime, x.name, x.size);
    select * into m from public.evt_media where drive_file_id = x.id;
    ev := m.event_id;
    if ev is null then select e.id into ev from public.evt_events e where e.drive_folder_id = x.parent and k = 'media' order by e.starts_at desc limit 1; end if;
    insert into public.doc_items as d (kind, title, name, mime, size, md5, drive_id, folder_id, parent, path, url, type, season, pinned, logo, event_id, share_ok, share_by, taken_at, width, height, seconds,
        text_state, thumb_state, created_at, changed_at, changed_by)
    values (k, left(coalesce(nullif(trim(case when k = 'media' or x.mime not like 'application/vnd.google-apps.%' then regexp_replace(x.name, '\.[A-Za-z0-9]{1,5}$', '') else x.name end), ''), 'Untitled'), 300), left(x.name, 300), x.mime, x.size, x.md5, x.id, f.id, x.parent, (spot).path, x.link,
        case when k = 'drive' then f.type end, coalesce(case when f.season_from_name then public.doc_year(concat_ws(' / ', (spot).path, x.name)) end, f.season), f.pin and k = 'drive', f.feeds = 'logos' and k = 'media',
        ev, coalesce(m.share_ok, false), m.share_set_by, coalesce(x.taken, x.created at time zone 'America/Chicago'), x.width, x.height, x.seconds,
        case when readable then 'todo' else 'none' end, case when k = 'media' then 'todo' else 'none' end, coalesce(x.created, now()), coalesce(x.modified, now()), left(x.who, 100))
    on conflict (drive_id) do update set
        title = case when d.titled then d.title else excluded.title end, name = excluded.name, mime = excluded.mime, kind = excluded.kind, size = excluded.size, md5 = excluded.md5, folder_id = excluded.folder_id, parent = excluded.parent, path = excluded.path, url = excluded.url,
        season = coalesce(d.season, excluded.season), logo = excluded.logo, event_id = coalesce(d.event_id, excluded.event_id), width = excluded.width, height = excluded.height, seconds = excluded.seconds, gone_at = null,
        text_state = case when excluded.text_state = 'todo' and (d.changed_at <> excluded.changed_at or d.text_state = 'none') then 'todo' else d.text_state end, text_tries = case when d.changed_at <> excluded.changed_at then 0 else d.text_tries end,
        thumb_state = case when excluded.thumb_state = 'todo' and (d.md5 is distinct from excluded.md5 or d.thumb_state = 'none') then 'todo' else d.thumb_state end, thumb_tries = case when d.md5 is distinct from excluded.md5 then 0 else d.thumb_tries end,
        changed_at = excluded.changed_at, changed_by = excluded.changed_by
    returning * into i;
    if k = 'drive' and f.topic_id is not null and not exists (select 1 from public.doc_item_topics where item_id = i.id) then
      insert into public.doc_item_topics (item_id, topic_id) values (i.id, f.topic_id) on conflict do nothing;
    end if;
    touched := touched || i.id; n := n + 1;
  end loop;
  perform public.doc_reindex(touched);
  return n;
end $$;

-- PDFs and Office files that were already in the index get read too.
update public.doc_items set text_state = 'todo', text_tries = 0
 where kind = 'drive' and text_state = 'none' and gone_at is null and public.doc_readable(mime, name, size);

create or replace function public.doc_label(p_ids uuid[], p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare x uuid; ev uuid;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then return; end if;
  if cardinality(p_ids) > 500 then raise exception 'That''s too many at once. Pick 500 or fewer.'; end if;
  foreach x in array p_ids loop
    if not public.doc_edits(x) then raise exception 'You can''t change the labels on %.', coalesce((select '"' || title || '"' from public.doc_items where id = x and public.doc_sees(id)), 'that doc'); end if;
  end loop;
  if p ? 'pinned' then perform public.doc_need('organize'); end if;
  if p ? 'people' then perform public.doc_need('folders'); end if;
  if p ? 'title' and trim(coalesce(p->>'title', '')) = '' then raise exception 'Give it a title.'; end if;
  ev := nullif(p->>'event', '')::uuid;
  if ev is not null and public.doc_event(ev) is null then raise exception 'Pick an event from the list.'; end if;
  if nullif(p->>'replaced_by', '') is not null and ((p->>'replaced_by')::uuid = any (p_ids) or not public.doc_sees((p->>'replaced_by')::uuid)) then raise exception 'Pick a different doc as the replacement.'; end if;
  update public.doc_items i set
    title = case when p ? 'title' then left(trim(p->>'title'), 300) else i.title end, titled = i.titled or p ? 'title',
    summary = case when p ? 'summary' then nullif(left(trim(p->>'summary'), 500), '') else i.summary end,
    type = case when p ? 'type' then nullif(p->>'type', '') else i.type end,
    season = case when p ? 'season' then nullif(p->>'season', '')::int else i.season end,
    subteam = case when p ? 'subteam' then nullif(p->>'subteam', '') else i.subteam end,
    tags = case when p ? 'tags' then public.doc_tidy(p->'tags') when p ? 'add_tags' then public.doc_tidy(to_jsonb(i.tags) || (p->'add_tags')) else i.tags end,
    aliases = case when p ? 'aliases' then public.doc_tidy(p->'aliases') else i.aliases end,
    owner_id = case when p ? 'owner' then nullif(p->>'owner', '')::uuid else i.owner_id end,
    check_by = case when p ? 'check_by' then nullif(p->>'check_by', '')::date else i.check_by end,
    audience = case when p ? 'audience' then nullif(p->>'audience', '') else i.audience end,
    people = case when p ? 'people' then array(select jsonb_array_elements_text(p->'people')::uuid) else i.people end,
    event_id = case when p ? 'event' then ev else i.event_id end,
    day = case when p ? 'day' then nullif(p->>'day', '')::date else i.day end,
    section = case when p ? 'section' then nullif(p->>'section', '') else i.section end,
    pinned = case when p ? 'pinned' then (p->>'pinned')::boolean else i.pinned end,
    replaced_by = case when p ? 'replaced_by' then nullif(p->>'replaced_by', '')::uuid else i.replaced_by end,
    copy_todo = i.copy_todo or i.kind = 'page'
  where i.id = any (p_ids);
  -- Something only some people may see can't stay approved for the public site.
  update public.doc_items i set site_ok = false where i.id = any (p_ids) and i.site_ok and coalesce(i.audience, 'everyone') <> 'everyone';
  if p ? 'topics' then
    delete from public.doc_item_topics where item_id = any (p_ids);
    insert into public.doc_item_topics (item_id, topic_id) select a, t.id from unnest(p_ids) a cross join public.doc_topics t where t.id in (select jsonb_array_elements_text(p->'topics')::uuid);
  end if;
  perform public.doc_reindex(p_ids);
end $$;

create or replace function public.doc_home()
returns jsonb language sql stable security definer set search_path = public as $$
  with seen as materialized (select v.id from public.doc_visible() v(id))
  select case when public.doc_can('open_app') then jsonb_build_object(
    'pinned', (select coalesce(jsonb_agg(public.doc_row(i) order by i.title), '[]') from (select i.* from public.doc_items i join seen using (id) where i.pinned order by i.title limit 20) i),
    'recent', (select coalesce(jsonb_agg(public.doc_row(i) order by i.changed_at desc), '[]') from (select i.* from public.doc_items i join seen using (id) where i.kind <> 'media' order by i.changed_at desc limit 8) i),
    'starred', (select coalesce(jsonb_agg(public.doc_row(i) order by s.at desc), '[]') from public.doc_stars s join seen on seen.id = s.item_id join public.doc_items i on i.id = s.item_id where s.user_id = auth.uid()),
    -- What I look after that's past its date.
    'due', (select coalesce(jsonb_agg(public.doc_row(i) order by i.check_by), '[]') from (select i.* from public.doc_items i join seen using (id) where i.owner_id = auth.uid() and i.check_by < current_date and i.replaced_by is null order by i.check_by limit 10) i),
    'popular', (select coalesce(jsonb_agg(q), '[]') from (select q from public.doc_searches where day > current_date - 7 and found group by q having count(distinct user_id) >= 3 order by count(distinct user_id) desc, q limit 5) z)) end;
$$;

-- A search the way it's compared: lower case, single spaces.
create or replace function public.doc_want_key(t text)
returns text language sql immutable as $$ select lower(trim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g'))) $$;

drop function if exists public.doc_log_search(text);
create or replace function public.doc_log_search(p_q text, p_found boolean default true)
returns void language sql security definer set search_path = public as $$
  insert into public.doc_searches (user_id, q, found) select auth.uid(), public.doc_want_key(p_q), p_found where public.doc_can('open_app') and length(trim(p_q)) between 3 and 60 on conflict do nothing;
$$;

-- ============================================================
-- 3. The engineering notebook
-- ============================================================
create or replace function public.doc_day(i public.doc_items)
returns date language sql stable as $$ select coalesce(i.day, (i.created_at at time zone 'America/Chicago')::date) $$;

-- The season a notebook entry belongs to: its label, or else the one its day falls in (fall counts toward next year).
create or replace function public.doc_nb_season(i public.doc_items)
returns int language sql stable as $$
  select coalesce(nullif(i.season, 0), extract(year from public.doc_day(i))::int + case when extract(month from public.doc_day(i)) >= 8 then 1 else 0 end);
$$;

-- p: {season, subteam, month: '2027-01', all, from, to, checked}. One month at a time, newest first. `all` is for the PDF: every
-- entry that fits, oldest first.
create or replace function public.doc_notebook(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s int; mon text; every boolean := coalesce((p->>'all')::boolean, false); res jsonb; now_s int := extract(year from now())::int + case when extract(month from now()) >= 8 then 1 else 0 end;
begin
  if not public.doc_can('open_app') then return null; end if;
  with n as materialized (
    select i.id, public.doc_day(i) as d, public.doc_nb_season(i) as s, i.subteam, i.checked_at is not null as ok
      from public.doc_visible() v(id) join public.doc_items i on i.id = v.id where i.type = 'notebook' and i.kind in ('page', 'drive')
  ), pick as (
    -- Without a pick: this season, or the latest one that has entries.
    select coalesce((p->>'season')::int, case when exists (select 1 from n where n.s = now_s) then now_s else (select max(n.s) from n) end, now_s) as s
  ), here as materialized (
    select n.* from n, pick where n.s = pick.s and (p->>'subteam' is null or n.subteam = p->>'subteam')
       and (p->>'from' is null or n.d >= (p->>'from')::date) and (p->>'to' is null or n.d <= (p->>'to')::date) and (not coalesce((p->>'checked')::boolean, false) or n.ok)
  ), mo as (
    select coalesce(p->>'month', (select to_char(max(d), 'YYYY-MM') from here)) as m
  ), show as (
    select here.* from here, mo where every or to_char(here.d, 'YYYY-MM') = mo.m
  )
  select jsonb_build_object('season', (select pick.s from pick), 'month', (select mo.m from mo),
    'seasons', (select coalesce(jsonb_agg(distinct n.s), '[]') from n),
    'subteams', (select coalesce(jsonb_agg(distinct n.subteam) filter (where n.subteam is not null), '[]') from n, pick where n.s = pick.s),
    'total', (select count(*) from here),
    'months', (select coalesce(jsonb_agg(jsonb_build_object('m', z.m, 'n', z.c) order by z.m desc), '[]') from (select to_char(d, 'YYYY-MM') as m, count(*) as c from here group by 1) z),
    'rows', (select coalesce(jsonb_agg(public.doc_row(i) || jsonb_build_object('on', x.d, 'author', coalesce(public.doc_name(i.created_by), public.doc_name(i.owner_id), i.changed_by),
          'body', (select v.body from public.doc_versions v where v.item_id = i.id order by v.n desc limit 1))
          order by case when every then x.d - date '2000-01-01' else date '2000-01-01' - x.d end, case when every then i.created_at end, i.created_at desc), '[]')
        from (select * from show order by d limit 600) x join public.doc_items i on i.id = x.id))
  into res;
  return res;
end $$;

-- ============================================================
-- 4. Asking for a doc
-- ============================================================
-- The people the Wanted list is for: the same ones who have the Inbox.
create or replace function public.doc_runs_inbox(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select public.doc_can('check', uid) or public.doc_can('organize', uid) or public.doc_can('organize_subteam', uid);
$$;

create or replace function public.doc_want(p_q text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.doc_can('open_app') then jsonb_build_object(
    'mine', exists (select 1 from public.doc_wants w join public.doc_want_people p on p.want_id = w.id where w.key = public.doc_want_key(p_q) and w.closed_at is null and p.user_id = auth.uid()),
    'others', (select count(*) from public.doc_wants w join public.doc_want_people p on p.want_id = w.id where w.key = public.doc_want_key(p_q) and w.closed_at is null and p.user_id <> auth.uid())) end;
$$;

create or replace function public.doc_ask(p_q text, p_on boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k text := public.doc_want_key(p_q); x uuid;
begin
  perform public.doc_need('open_app');
  if length(k) not between 3 and 80 then raise exception 'Say what you need in 3 to 80 letters.'; end if;
  if p_on then
    if (select count(*) from public.doc_want_people p join public.doc_wants w on w.id = p.want_id where p.user_id = auth.uid() and w.closed_at is null) >= 20 then
      raise exception 'You''ve asked for 20 docs already. Wait until some of them are written.';
    end if;
    insert into public.doc_wants (q, key) values (trim(regexp_replace(p_q, '\s+', ' ', 'g')), k) on conflict (key) where closed_at is null do nothing;
    select id into x from public.doc_wants where key = k and closed_at is null;
    insert into public.doc_want_people (want_id, user_id) values (x, auth.uid()) on conflict do nothing;
  else
    delete from public.doc_want_people p using public.doc_wants w where w.id = p.want_id and w.key = k and w.closed_at is null and p.user_id = auth.uid();
    delete from public.doc_wants w where w.key = k and w.closed_at is null and not exists (select 1 from public.doc_want_people p where p.want_id = w.id);
  end if;
  return public.doc_want(p_q);
end $$;

create or replace function public.doc_wanted()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(z.j order by z.n desc, z.at desc), '[]') from (
    select w.created_at as at, count(p.user_id) as n, jsonb_build_object('id', w.id, 'q', w.q, 'at', w.created_at, 'n', count(p.user_id), 'who', jsonb_agg(public.doc_name(p.user_id) order by p.at),
        'searched', (select count(*) from public.doc_searches s where s.q = w.key), 'task', (select t.number from public.tsk_tasks t where t.number = w.task)) as j
      from public.doc_wants w join public.doc_want_people p on p.want_id = w.id where w.closed_at is null and public.doc_runs_inbox() group by w.id) z;
$$;

-- Answered by a doc (the people who asked are told), made into a task, or set aside. Whoever wrote the doc may close it with their own.
create or replace function public.doc_want_done(p_id uuid, p_item uuid default null, p_task int default null)
returns void language plpgsql security definer set search_path = public as $$
declare w public.doc_wants;
begin
  if not public.doc_runs_inbox() and not exists (select 1 from public.doc_items where id = p_item and created_by = auth.uid() and public.doc_can('write')) then
    raise exception 'You don''t have permission to do that.';
  end if;
  if p_task is not null then update public.doc_wants set task = p_task where id = p_id and closed_at is null; return; end if;
  if p_item is not null and not public.doc_sees(p_item) then raise exception 'That doc isn''t here any more.'; end if;
  update public.doc_wants set closed_at = now(), closed_by = auth.uid(), item_id = p_item where id = p_id and closed_at is null returning * into w;
  if w.id is not null and p_item is not null then
    insert into public.doc_alerts (user_id, kind, item_id, message)
    select p.user_id, 'ready', p_item, w.q from public.doc_want_people p where p.want_id = w.id and p.user_id <> auth.uid();
  end if;
end $$;

create or replace function public.doc_inbox_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.doc_runs_inbox() then (select count(*)::int from public.doc_inbox_ids())
    + (select count(*)::int from public.doc_wants w where w.closed_at is null and exists (select 1 from public.doc_want_people p where p.want_id = w.id)) else 0 end;
$$;

-- ============================================================
-- 5. Docs attached in other apps
-- ============================================================
-- May this person see (or change) the task, module, part or event itself? The other app's own rule decides.
create or replace function public.doc_use_ok(p_app text, p_ref uuid, p_change boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case p_app
    when 'task' then case when p_change then public.tsk_works(p_ref) else public.tsk_sees_task(p_ref) end
    when 'training' then case when p_change then public.trn_can_edit(p_ref)
      else public.is_active_member() and exists (select 1 from public.trn_modules m where m.id = p_ref and (m.status = 'published' or public.trn_can_edit(m.id) or public.trn_can_publish(m.id))) end
    when 'part' then public.inv_can(case when p_change then 'edit_parts' else 'open_app' end) and exists (select 1 from public.inv_parts where id = p_ref)
    when 'event' then case when p_change then public.evt_manages(p_ref) else public.evt_visible(p_ref) end
  end, false);
$$;

-- The docs on one of those. Null when the person can't open Documentation, so the other app shows nothing.
create or replace function public.doc_on(p_app text, p_ref uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.doc_can('open_app') and public.doc_use_ok(p_app, p_ref, false) then jsonb_build_object('change', public.doc_use_ok(p_app, p_ref, true),
    'docs', (select coalesce(jsonb_agg(public.doc_row(i) order by u.added_at), '[]') from public.doc_uses u join public.doc_items i on i.id = u.item_id where u.app = p_app and u.ref = p_ref and i.kind <> 'media' and public.doc_sees(i.id))) end;
$$;

create or replace function public.doc_use(p_app text, p_ref uuid, p_item uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.doc_can('open_app') or not public.doc_use_ok(p_app, p_ref, true) then raise exception 'You can''t change the docs here.'; end if;
  if not public.doc_sees(p_item) then raise exception 'That doc isn''t here any more.'; end if;
  if p_on then
    if (select count(*) from public.doc_uses where app = p_app and ref = p_ref) >= 30 then raise exception 'That''s 30 docs already. Take one off first.'; end if;
    insert into public.doc_uses (item_id, app, ref, added_by) values (p_item, p_app, p_ref, auth.uid()) on conflict do nothing;
  else delete from public.doc_uses where item_id = p_item and app = p_app and ref = p_ref; end if;
end $$;

-- "Used in", with only the things this person may open.
create or replace function public.doc_used_in(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('app', z.app, 'key', z.key, 'title', z.title) order by z.app, z.title), '[]') from (
    select u.app, case u.app when 'task' then (select t.number::text from public.tsk_tasks t where t.id = u.ref) when 'training' then (select m.slug from public.trn_modules m where m.id = u.ref)
             when 'part' then (select x.code from public.inv_parts x where x.id = u.ref) else u.ref::text end as key,
           case u.app when 'task' then (select t.title from public.tsk_tasks t where t.id = u.ref) when 'training' then (select m.title from public.trn_modules m where m.id = u.ref)
             when 'part' then (select x.name from public.inv_parts x where x.id = u.ref) else (select e.title from public.evt_events e where e.id = u.ref) end as title
      from public.doc_uses u where u.item_id = p_id and public.doc_sees(p_id) and public.doc_use_ok(u.app, u.ref, false)) z where z.title is not null;
$$;

-- ============================================================
-- 6. Alerts
-- ============================================================
-- Once a day: tell owners about docs past their check-by date, then again every 30 days until someone checks them.
create or replace function public.doc_daily()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with due as (
    update public.doc_items i set reminded_on = current_date
     where i.check_by < current_date and i.owner_id is not null and i.replaced_by is null and i.deleted_at is null and i.gone_at is null and not i.hidden
       and (i.reminded_on is null or i.reminded_on < i.check_by or i.reminded_on <= current_date - 30) and public.doc_sees(i.id, i.owner_id)
    returning i.id, i.owner_id)
  insert into public.doc_alerts (user_id, kind, item_id) select owner_id, 'due', id from due;
  get diagnostics n = row_count;
  delete from public.doc_searches where day < current_date - 400;
  return n;
end $$;

-- Takes what's waiting, leaving out anything the person can't see any more.
create or replace function public.doc_alert_batch()
returns jsonb language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  with a as (delete from public.doc_alerts where id in (select id from public.doc_alerts order by id limit 500 for update skip locked) returning *)
  select coalesce(jsonb_agg(jsonb_build_object('to', a.user_id, 'kind', a.kind, 'code', i.code, 'title', i.title, 'message', a.message) order by a.id), '[]') into res
    from a join public.doc_items i on i.id = a.item_id where public.doc_sees(i.id, a.user_id);
  return res;
end $$;

-- ============================================================
-- 7. Who may call what
-- ============================================================
do $$
declare t text; f record;
  member_fns text[] := array['doc_label','doc_home','doc_log_search','doc_notebook','doc_want','doc_ask','doc_wanted','doc_want_done','doc_inbox_count','doc_on','doc_use','doc_used_in'];
  server_fns text[] := array['doc_row','doc_readable','doc_ingest','doc_day','doc_nb_season','doc_want_key','doc_runs_inbox','doc_use_ok','doc_daily','doc_alert_batch'];
begin
  foreach t in array array['doc_wants','doc_want_people','doc_uses','doc_alerts'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (member_fns || server_fns) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname = any (member_fns) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
