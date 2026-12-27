-- 0103: one request per time entry in Attendance / Hours.
-- Run after 0102. Safe to run more than once.
--
-- * Editing an entry sets its start, end and description together (att_save_entry). Before, tracked hours
--   needed a write-up approved and then a separate time fix.
-- * Tracked hours that aren't approved yet are their own request: the new times go on the entry, the
--   original ones are kept beside them for the approver, and one approval covers everything. Changed times
--   still need someone who approves time fixes, as before.
-- * Changing a waiting request updates it. Approvers are alerted the first time only.
-- * Team Admins can choose not to alert anyone about their own requests.

alter table public.att_sessions add column if not exists orig_started_at timestamptz;   -- as tracked, before the member changed it
alter table public.att_sessions add column if not exists orig_ended_at timestamptz;
alter table public.att_sessions add column if not exists ask_reason text;
alter table public.att_sessions add column if not exists asked_at timestamptz;          -- changed times sent for approval (approvers alerted)
alter table public.att_fix_requests add column if not exists updated_at timestamptz not null default now();
alter table public.att_fix_requests drop constraint if exists att_fix_requests_kind_check;
alter table public.att_fix_requests add constraint att_fix_requests_kind_check check (kind in ('in','out','edit','missing','delete'));
alter table public.att_prefs add column if not exists quiet boolean not null default false;

create or replace function public.att_times_changed(x public.att_sessions)
returns boolean language sql immutable set search_path = public as $$
  select coalesce(x.orig_started_at <> x.started_at, false) or coalesce(x.orig_ended_at <> x.ended_at, false);
$$;

-- Tracking that carries on (Undo) has no original end yet.
create or replace function public.att_reopened()
returns trigger language plpgsql set search_path = public as $$ begin new.orig_ended_at := null; return new; end $$;
drop trigger if exists att_sessions_reopened on public.att_sessions;
create trigger att_sessions_reopened before update on public.att_sessions
  for each row when (old.ended_at is not null and new.ended_at is null) execute function public.att_reopened();

-- ---------------------------------------------------- Team Admin: don't alert others about my requests
create or replace function public.att_is_team_admin(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and status = 'active' and role = 'lead' and coalesce(is_team_admin, false));
$$;
create or replace function public.att_quiet(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.att_is_team_admin(uid) and coalesce((select quiet from public.att_prefs where member_id = uid), false);
$$;
create or replace function public.att_set_quiet(p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.att_is_team_admin(auth.uid()) then raise exception 'Only a Team Admin can turn this on.'; end if;
  insert into public.att_prefs (member_id, quiet) values (auth.uid(), coalesce(p_on, false))
  on conflict (member_id) do update set quiet = excluded.quiet, updated_at = now();
end $$;
create or replace function public.att_my_prefs()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'hide_from_board', coalesce(p.hide_from_board, false),
    'has_pin', p.pin_hash is not null,
    'locked_until', case when p.pin_locked_until > now() then p.pin_locked_until end,
    'auto_in', coalesce(p.auto_in, true),
    'auto_out', coalesce(p.auto_out, true),
    'auto_scan', s.auto_scan,
    'can_quiet', public.att_is_team_admin(auth.uid()),
    'quiet', public.att_quiet(auth.uid()))
    from public.att_settings_row() s left join public.att_prefs p on p.member_id = auth.uid();
$$;

-- ---------------------------------------------------- Save an entry
-- p_session: the entry to change, or null for a new one. p_request: a waiting new entry to change.
-- p_event + p_occ link a new entry to a meeting. Returns {state, ping, quiet}:
--   running = start changed while still tracking, saved = done with no approval needed,
--   sent = now waiting for approval, updated = it already was. ping: alert the approvers.
create or replace function public.att_save_entry(p_session uuid, p_request uuid, p_start timestamptz, p_end timestamptz, p_note text,
  p_reason text default null, p_event uuid default null, p_occ timestamptz default null, p_photo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.att_settings := public.att_settings_row();
  quiet boolean := public.att_quiet(uid);
  x public.att_sessions;
  r public.att_fix_requests;
  m public.att_meetings;
  a timestamptz := p_start; b timestamptz := p_end;
  descr text := nullif(left(trim(coalesce(p_note, '')), 1000), '');
  why text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
  ph text := nullif(trim(coalesce(p_photo, '')), '');
  moved boolean := true;
  waiting boolean; changed boolean; old_fix boolean;
  delta numeric;
begin
  if not public.att_can('use') then raise exception 'You can''t use Attendance.'; end if;
  if p_request is not null then
    select * into r from public.att_fix_requests where id = p_request and member_id = uid and kind <> 'delete' for update;
    if not found or r.status <> 'pending' then raise exception 'That request was already decided. Reload the page to see it.'; end if;
  end if;

  if coalesce(r.session_id, p_session) is not null then
    select * into x from public.att_sessions where id = coalesce(r.session_id, p_session) and member_id = uid for update;
    if not found then raise exception 'That isn''t one of your entries.'; end if;
    -- The form works in whole minutes, so the same minute means "not changed".
    if a is null or date_trunc('minute', a) = date_trunc('minute', x.started_at) then a := x.started_at; end if;
    if b is null or date_trunc('minute', b) = date_trunc('minute', x.ended_at) then b := x.ended_at; end if;
    moved := a <> x.started_at or b is distinct from x.ended_at;
  else
    if a is null then raise exception 'Pick the time you started.'; end if;
    if b is null then raise exception 'Pick the time you finished.'; end if;
  end if;
  if moved then
    if a < now() - make_interval(days => s.fix_days) then
      raise exception 'Entries can only go back % days. Ask a Lead to add older ones.', s.fix_days;
    end if;
    perform public.att_check_times(uid, x.id, a, b);
  end if;

  -- 1. Tracked hours that aren't approved yet: the entry is the request.
  if x.kind = 'tracked' and x.review in ('needs_note', 'pending', 'declined') then
    if b is null then
      if not moved then raise exception 'Change the start time first.'; end if;
      update public.att_sessions set started_at = a, orig_started_at = coalesce(orig_started_at, x.started_at),
             note = coalesce(descr, note), ask_reason = coalesce(why, ask_reason), updated_at = now() where id = x.id;
      perform public.att_log(x.id, uid, 'entry_changed', x.started_at, null, a, null, uid, why);
      return jsonb_build_object('state', 'running', 'ping', false, 'quiet', quiet);
    end if;
    if descr is null or length(descr) < 5 then raise exception 'Write a few words about what you did.'; end if;
    if ph is not null and ph !~ ('^' || uid::text || '/') then raise exception 'Bad photo.'; end if;
    if s.track_photo = 'off' then ph := null; end if;
    if s.track_photo = 'required' and coalesce(ph, x.photo_path) is null then raise exception 'Add a photo of what you worked on.'; end if;
    waiting := x.review = 'pending';
    -- A time fix from before entries had one request is replaced by this.
    update public.att_fix_requests set status = 'cancelled', decided_at = now(), decision_note = 'Now part of the entry itself'
     where session_id = x.id and status = 'pending' and kind <> 'delete';
    old_fix := found;
    update public.att_sessions set started_at = a, ended_at = b,
           orig_started_at = coalesce(orig_started_at, x.started_at), orig_ended_at = coalesce(orig_ended_at, x.ended_at, now()),
           auto_closed = auto_closed and b is not distinct from x.ended_at,
           note = descr, photo_path = coalesce(ph, photo_path), ask_reason = why,
           review = 'pending', review_note = null, updated_at = now()
     where id = x.id returning * into x;
    changed := public.att_times_changed(x);
    if moved then perform public.att_log(x.id, uid, 'entry_changed', x.orig_started_at, x.orig_ended_at, a, b, uid, why); end if;
    if changed and x.asked_at is null then update public.att_sessions set asked_at = now() where id = x.id; end if;
    return jsonb_build_object('state', case when waiting then 'updated' else 'sent' end, 'quiet', quiet,
                              'ping', changed and x.asked_at is null and not old_fix and not quiet);
  end if;

  -- 2. Any other entry of mine: a request, or a change to the one already waiting.
  if x.id is not null then
    if exists (select 1 from public.att_fix_requests f where f.session_id = x.id and f.kind = 'delete' and f.status = 'pending') then
      raise exception 'Someone asked to delete this entry. Wait until that''s decided.';
    end if;
    if r.id is null then
      select * into r from public.att_fix_requests where session_id = x.id and status = 'pending' order by created_at desc limit 1 for update;
    end if;
    if not moved and r.id is null then
      if descr is not distinct from x.note then raise exception 'Change a time or the description first.'; end if;
      if x.kind <> 'tracked' then   -- a description on a meeting changes no hours
        update public.att_sessions set note = descr, updated_at = now() where id = x.id;
        return jsonb_build_object('state', 'saved', 'ping', false, 'quiet', quiet);
      end if;
    end if;
    why := coalesce(why, r.reason, descr);
    if length(coalesce(why, '')) < 2 then raise exception 'Say briefly why (for example "phone died").'; end if;
    delta := (abs(extract(epoch from a - x.started_at)) + abs(extract(epoch from coalesce(b, now()) - coalesce(x.ended_at, now())))) / 60;

  -- 3. A new entry.
  else
    if descr is null or length(descr) < 5 then raise exception 'Write a few words about what you did.'; end if;
    if p_event is not null then
      select * into m from public.att_meetings where event_id = p_event and occ_start = p_occ;
      if not found then raise exception 'That meeting isn''t on the calendar any more.'; end if;
      if not (a < m.ends_at and b > m.starts_at) then raise exception 'Your time doesn''t overlap %.', m.title; end if;
    end if;
    if exists (select 1 from public.att_fix_requests f where f.member_id = uid and f.kind = 'missing' and f.status = 'pending'
                 and f.id is distinct from r.id and f.want_started_at < b and f.want_ended_at > a) then
      raise exception 'You already asked for part of that time. Change that request instead (Requests > Edit).';
    end if;
    why := coalesce(why, 'Added a time entry');
    delta := extract(epoch from b - a) / 60;
  end if;

  waiting := r.id is not null;
  if waiting then
    update public.att_fix_requests set kind = case when x.id is null then 'missing' else 'edit' end, want_started_at = a, want_ended_at = b,
           reason = why, description = descr, meeting_event_id = m.event_id, meeting_start = m.occ_start, updated_at = now()
     where id = r.id returning * into r;
  else
    insert into public.att_fix_requests (member_id, session_id, kind, want_started_at, want_ended_at, reason, description, meeting_event_id, meeting_start, requested_by)
    values (uid, x.id, case when x.id is null then 'missing' else 'edit' end, a, b, why, descr, m.event_id, m.occ_start, uid) returning * into r;
  end if;
  -- Small fixes can approve themselves (Lead setting, off by default).
  if s.auto_approve_minutes > 0 and delta <= s.auto_approve_minutes then
    perform public.att_apply_fix(r, a, b, null);
    update public.att_fix_requests set status = 'approved', decided_at = now(), decision_note = 'Auto-approved (small fix)' where id = r.id;
    return jsonb_build_object('state', 'saved', 'ping', false, 'quiet', quiet);
  end if;
  return jsonb_build_object('state', case when waiting then 'updated' else 'sent' end, 'ping', not waiting and not quiet, 'quiet', quiet);
end $$;

-- As in 0048, plus 'edit': start, end and description at once.
create or replace function public.att_apply_fix(r public.att_fix_requests, a timestamptz, b timestamptz, actor uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if r.kind = 'delete' then
    select * into x from public.att_sessions where id = r.session_id for update;
    if not found then return; end if;
    perform public.att_log(x.id, x.member_id, 'deleted', x.started_at, x.ended_at, null, null, actor, r.reason);
    delete from public.att_sessions where id = x.id;
    return;
  end if;
  if r.kind = 'edit' and r.session_id is null then raise exception 'That session no longer exists.'; end if;
  if r.kind = 'missing' or r.session_id is null then
    insert into public.att_sessions (member_id, started_at, ended_at, source, created_by, kind, meeting_event_id, meeting_start,
                                     note, review, reviewed_by, reviewed_at)
    values (r.member_id, a, b, 'fix', actor,
            case when r.meeting_event_id is not null then 'meeting' else 'tracked' end,
            r.meeting_event_id, r.meeting_start,
            coalesce(r.description, case when r.meeting_event_id is null then r.reason end),
            case when r.meeting_event_id is null then 'approved' end,
            case when r.meeting_event_id is null then actor end,
            case when r.meeting_event_id is null then now() end)
    returning * into x;
    perform public.att_log(x.id, r.member_id, 'fix_added', null, null, a, b, actor, r.reason);
  else
    select * into x from public.att_sessions where id = r.session_id for update;
    if not found then raise exception 'That session no longer exists.'; end if;
    update public.att_sessions
       set started_at = coalesce(a, started_at),
           ended_at = case when r.kind = 'out' then b when r.kind = 'edit' then coalesce(b, ended_at) else ended_at end,
           auto_closed = case when r.kind = 'out' or (r.kind = 'edit' and b is not null) then false else auto_closed end,
           note = case when r.kind = 'edit' then coalesce(r.description, note) else note end,
           updated_at = now()
     where id = x.id;
    perform public.att_log(x.id, r.member_id, 'fix_' || r.kind, x.started_at, x.ended_at,
                           coalesce(a, x.started_at), case when r.kind = 'out' then b when r.kind = 'edit' then coalesce(b, x.ended_at) else x.ended_at end, actor, r.reason);
  end if;
end $$;
revoke execute on function public.att_apply_fix(public.att_fix_requests, timestamptz, timestamptz, uuid) from public, anon, authenticated;

-- ---------------------------------------------------- Deciding
-- p_seen: the request's updated_at when the approver opened it, so nobody approves times they haven't seen.
drop function if exists public.att_decide_fix(uuid, text, timestamptz, timestamptz, text);
create or replace function public.att_decide_fix(p_id uuid, p_decision text, p_start timestamptz default null, p_end timestamptz default null, p_note text default null, p_seen timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.att_fix_requests; a timestamptz; b timestamptz;
begin
  select * into r from public.att_fix_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'That request was already handled.'; end if;
  if p_seen is not null and p_seen <> r.updated_at then raise exception 'They changed this request since you opened it. Check it again, then decide.'; end if;
  if r.kind = 'delete' then
    if not public.att_is_adult_staff() then raise exception 'Only a mentor or Lead can approve deleting an entry.'; end if;
    if r.requested_by = auth.uid() then raise exception 'Another mentor or Lead has to approve your request.'; end if;
  elsif not public.att_can('approve') then
    raise exception 'You don''t have permission to approve fixes.';
  end if;
  if r.member_id = auth.uid() then raise exception 'Someone else has to approve your own request.'; end if;
  if p_decision = 'approve' then
    if r.kind = 'delete' then
      perform public.att_apply_fix(r, null, null, auth.uid());
      update public.att_fix_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(),
             decision_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
      return jsonb_build_object('ok', true, 'member_id', r.member_id, 'kind', r.kind);
    end if;
    a := coalesce(p_start, r.want_started_at); b := coalesce(p_end, r.want_ended_at);
    perform public.att_check_times(r.member_id, r.session_id, a, case when r.kind = 'in' or (r.kind = 'edit' and b is null) then (select ended_at from public.att_sessions where id = r.session_id) else b end);
    perform public.att_apply_fix(r, a, b, auth.uid());
    update public.att_fix_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(),
           want_started_at = a, want_ended_at = b, decision_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  elsif p_decision = 'decline' then
    update public.att_fix_requests set status = 'declined', decided_by = auth.uid(), decided_at = now(),
           decision_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  else
    raise exception 'Unknown decision.';
  end if;
  return jsonb_build_object('ok', true, 'member_id', r.member_id, 'kind', r.kind);
end $$;

drop function if exists public.att_review_hours(uuid, text, text);
create or replace function public.att_review_hours(p_id uuid, p_decision text, p_note text default null, p_seen timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if not public.att_can('approve_hours') then raise exception 'You don''t have permission to approve hours.'; end if;
  if p_decision not in ('approve','decline') then raise exception 'Unknown decision.'; end if;
  select * into x from public.att_sessions where id = p_id for update;
  if not found or x.kind <> 'tracked' then raise exception 'Unknown session.'; end if;
  if x.member_id = auth.uid() then raise exception 'Someone else has to approve your own hours.'; end if;
  if not coalesce(public.att_hours_scope(auth.uid(), x.member_id), false) then
    raise exception 'You can''t approve this person''s hours (Sub-Team Leads: their subteam; Captains: students and mentors).';
  end if;
  if public.att_times_changed(x) and not public.att_can('approve') then raise exception 'They changed the times, so someone who approves time fixes has to decide this one.'; end if;
  if p_seen is not null and p_seen <> x.updated_at then raise exception 'They changed this entry since you opened it. Check it again, then decide.'; end if;
  if x.review not in ('pending','needs_note','declined') then raise exception 'Already decided.'; end if;
  if p_decision = 'decline' and length(trim(coalesce(p_note, ''))) < 2 then raise exception 'Add a short note so they know why.'; end if;
  update public.att_sessions set review = case when p_decision = 'approve' then 'approved' else 'declined' end,
         asked_at = case when p_decision = 'approve' then asked_at end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), updated_at = now()
   where id = x.id;
  perform public.att_log(x.id, x.member_id, case when p_decision = 'approve' then 'hours_approved' else 'hours_declined' end,
                         null, null, x.started_at, x.ended_at, auth.uid(), nullif(trim(coalesce(p_note, '')), ''));
  return jsonb_build_object('ok', true, 'member_id', x.member_id);
end $$;

-- As in 0030, with the original times. Changed ones show only to people who approve time fixes.
drop function if exists public.att_track_queue();
create or replace function public.att_track_queue()
returns table (id uuid, member_id uuid, name text, role text, subteams text[], started_at timestamptz, ended_at timestamptz,
               online boolean, note text, photo_path text, source text, orig_started_at timestamptz, orig_ended_at timestamptz,
               ask_reason text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.att_can('approve_hours') then raise exception 'You don''t have permission to approve hours.'; end if;
  return query
  select x.id, x.member_id, public.att_display_name(p), p.role, p.subteams, x.started_at, x.ended_at, x.online, x.note, x.photo_path, x.source,
         case when public.att_times_changed(x) then x.orig_started_at end, case when public.att_times_changed(x) then x.orig_ended_at end,
         x.ask_reason, x.updated_at
    from public.att_sessions x join public.profiles p on p.id = x.member_id
   where x.kind = 'tracked' and x.review = 'pending' and x.ended_at is not null
     and coalesce(public.att_hours_scope(auth.uid(), x.member_id), false)
     and (not public.att_times_changed(x) or public.att_can('approve'))
   order by x.started_at;
end $$;

create or replace function public.att_track_pending_count()
returns int language sql stable security definer set search_path = public as $$
  select case when public.att_can('approve_hours') then
    (select count(*)::int from public.att_sessions x where x.kind = 'tracked' and x.review = 'pending' and x.ended_at is not null
       and coalesce(public.att_hours_scope(auth.uid(), x.member_id), false)
       and (not public.att_times_changed(x) or public.att_can('approve')))
  else 0 end;
$$;

revoke execute on function public.att_is_team_admin(uuid), public.att_quiet(uuid) from public, anon, authenticated;
revoke execute on function public.att_set_quiet(boolean), public.att_save_entry(uuid, uuid, timestamptz, timestamptz, text, text, uuid, timestamptz, text),
  public.att_decide_fix(uuid, text, timestamptz, timestamptz, text, timestamptz), public.att_review_hours(uuid, text, text, timestamptz),
  public.att_track_queue() from public, anon;
grant execute on function public.att_set_quiet(boolean), public.att_save_entry(uuid, uuid, timestamptz, timestamptz, text, text, uuid, timestamptz, text),
  public.att_decide_fix(uuid, text, timestamptz, timestamptz, text, timestamptz), public.att_review_hours(uuid, text, text, timestamptz),
  public.att_track_queue() to authenticated;

notify pgrst, 'reload schema';
