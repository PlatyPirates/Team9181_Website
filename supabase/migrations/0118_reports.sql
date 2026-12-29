-- 0118: "Report a problem" button on every page. Each report becomes a task on a "Website feedback" board in Tasks.
-- Run in the Supabase SQL editor AFTER 0117_invoice_number.sql. Safe to run again.
--
-- Until it's run, the button is there but says reports aren't switched on yet.
-- The website (service role) files the reports, because parents can't open Tasks and visitors aren't signed in.

do $$ begin
  if to_regprocedure('public.tsk_end_rank(uuid,uuid,uuid)') is null or to_regprocedure('public.is_lead()') is null then
    raise exception 'Run the Tasks migrations (0066 to 0074) first.';
  end if;
end $$;

-- ============================================================
-- 1. The switch for visitors, and which board reports go to
-- ============================================================
create table if not exists public.rep_settings (
  id boolean primary key default true check (id),   -- one row only
  public_on boolean not null default false,          -- may people who aren't signed in send reports?
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.rep_settings (id) values (true) on conflict do nothing;
alter table public.rep_settings enable row level security;
-- The public pages need to know whether to show the button, so anyone may read the switch.
drop policy if exists "anyone reads the report switch" on public.rep_settings;
create policy "anyone reads the report switch" on public.rep_settings for select using (true);
drop policy if exists "leads change the report switch" on public.rep_settings;
create policy "leads change the report switch" on public.rep_settings for update to authenticated using (public.is_lead()) with check (public.is_lead());
revoke all on public.rep_settings from anon, authenticated;
grant select (id, public_on) on public.rep_settings to anon, authenticated;
grant update (public_on, updated_at, updated_by) on public.rep_settings to authenticated;

create table if not exists public.rep_board (
  id boolean primary key default true check (id),
  board_id uuid references public.tsk_boards(id) on delete set null
);
insert into public.rep_board (id) values (true) on conflict do nothing;
alter table public.rep_board enable row level security;  -- no policies: only the functions below use it

-- ============================================================
-- 2. Who sent what. The rest is on the task.
-- ============================================================
create table if not exists public.rep_reports (
  id uuid primary key default gen_random_uuid(),
  task_id uuid,            -- not a foreign key, so a task that's deleted and then restored is still linked
  reporter uuid references public.profiles(id) on delete cascade,
  title text not null,
  ip_hash text,            -- visitors only, to stop floods; emptied after a day
  created_at timestamptz not null default now()
);
create index if not exists rep_reports_recent on public.rep_reports (created_at desc);
create index if not exists rep_reports_mine on public.rep_reports (reporter, created_at desc);
alter table public.rep_reports enable row level security;  -- no policies

-- A new kind of Tasks alert. On until someone turns it off under My alerts.
alter table public.tsk_alerts drop constraint if exists tsk_alerts_kind_check;
alter table public.tsk_alerts add constraint tsk_alerts_kind_check check (kind in ('assigned','comment','help','unblocked','due','overdue','review','idea','report'));

-- ============================================================
-- 3. Filing a report
-- ============================================================
-- The board, made the first time it's needed (or again if it was deleted). Mentors and Leads only: reports can name people.
create or replace function public.rep_the_board()
returns uuid language plpgsql security definer set search_path = public as $$
declare b uuid; s text := public.tsk_season(); sl text := 'website-feedback';
begin
  select board_id into b from public.rep_board;
  if b is null then
    if exists (select 1 from public.tsk_boards where slug = sl) then sl := sl || '-' || substr(gen_random_uuid()::text, 1, 6); end if;
    insert into public.tsk_boards (slug, name, kind, season, color, review_required, staff_only)
    values (sl, 'Website feedback', 'project', s, '#0891b2', false, true) returning id into b;
    -- The people who hear about new reports. Changed under the board's settings, "People who run it".
    insert into public.tsk_board_members (board_id, member_id)
    select b, id from public.profiles where role = 'lead' and is_team_admin and status = 'active';
    update public.rep_board set board_id = b where id;
  end if;
  -- It's one board for good: it moves along with the season, and comes back if someone archived it.
  update public.tsk_boards set season = s, archived_at = null where id = b and (season <> s or archived_at is not null);
  return b;
end $$;

-- p: {uid?, ip?, title, body, priority, labels: [name], path?, link?}. Called by the website only, which has checked who this is.
create or replace function public.rep_submit(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := (nullif(p->>'uid', ''))::uuid; ip text := nullif(p->>'ip', ''); b uuid; s uuid; t public.tsk_tasks; m uuid; who text;
begin
  perform pg_advisory_xact_lock(hashtext('rep_submit'));
  update public.rep_reports set ip_hash = null where ip_hash is not null and created_at < now() - interval '1 day';
  if u is null then
    if not (select public_on from public.rep_settings) then raise exception 'Sign in to send a report.'; end if;
    if (select count(*) from public.rep_reports where reporter is null and ip_hash is not distinct from ip and created_at > now() - interval '1 hour') >= 5
       or (select count(*) from public.rep_reports where reporter is null and created_at > now() - interval '1 day') >= 50 then
      raise exception 'We''ve had a lot of reports just now. Please try again later.';
    end if;
  elsif (select count(*) from public.rep_reports where reporter = u and created_at > now() - interval '1 day') >= 40 then
    raise exception 'That''s a lot of reports for one day. Please send the rest tomorrow.';
  end if;
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Say what it''s about.'; end if;

  b := public.rep_the_board();
  s := coalesce(public.tsk_first('idea'), public.tsk_first('ready'), (select id from public.tsk_statuses where kind <> 'done' order by sort limit 1));
  insert into public.tsk_tasks (board_id, status_id, title, body, priority, position, created_by, rank, extra)
  values (b, s, left(trim(p->>'title'), 160), left(coalesce(p->>'body', ''), 8000),
          case when p->>'priority' in ('low','normal','high') then p->>'priority' else 'normal' end,
          public.tsk_end_pos(b, s), u, public.tsk_end_rank(b, null, null),
          case when nullif(p->>'link', '') is null then '{}'::jsonb
               else jsonb_build_object('links', jsonb_build_array(jsonb_build_object('url', p->>'link', 'text', left(coalesce(p->>'path', 'The page'), 80)))) end)
  returning * into t;
  insert into public.rep_reports (task_id, reporter, title, ip_hash) values (t.id, u, t.title, case when u is null then ip end);
  insert into public.tsk_activity (task_id, actor_id, what) values (t.id, u, case when u is null then 'Reported from the public website' else 'Reported from the website' end);
  perform public.tsk_put_labels(t.id, b, array(select jsonb_array_elements_text(coalesce(p->'labels', '[]'))), true);

  who := case when u is null then 'a visitor' else public.tsk_name(u) end;
  for m in select x.member_id from public.tsk_board_members x where x.board_id = b
           union select f.id from public.profiles f where f.role = 'lead' and f.is_team_admin and f.status = 'active'
             and not exists (select 1 from public.tsk_board_members where board_id = b) loop
    continue when m is not distinct from u;
    perform public.tsk_alert(m, 'report', t.id, 'Website report: ' || t.title, 'From ' || who || coalesce(', on ' || nullif(p->>'path', ''), '') || case when t.priority = 'high' then '. High priority' else '' end);
  end loop;
  return jsonb_build_object('id', t.id, 'n', t.number);
end $$;

-- What the person asking has sent, and how it's going. The task number only for people who can open it.
create or replace function public.rep_mine()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', coalesce(t.title, r.title), 'at', r.created_at, 'kind', public.tsk_kind(t.status_id),
           'n', case when t.id is not null and public.tsk_sees(t.board_id) then t.number end) order by r.created_at desc), '[]')
    from (select * from public.rep_reports where reporter = auth.uid() order by created_at desc limit 30) r
    left join public.tsk_tasks t on t.id = r.task_id;
$$;

revoke all on function public.rep_the_board(), public.rep_submit(jsonb), public.rep_mine() from public, anon, authenticated;
grant execute on function public.rep_submit(jsonb) to service_role;
grant execute on function public.rep_mine() to authenticated;

-- Make the board now, so its settings can be checked before the first report.
select public.rep_the_board();

notify pgrst, 'reload schema';
