-- 0040: Attendance time entries.
-- * Anyone can add a time entry (a "missing" fix) and link it to a meeting it overlaps.
--   Linked entries count toward that meeting; others become tracked hours, approved by the fix approval.
-- * Anyone can delete their own entries.
-- * A mentor or Lead can ask to delete a student's entry; another mentor or Lead approves it.
-- Run after 0030. Safe to run again.

alter table public.att_fix_requests add column if not exists meeting_event_id uuid references public.calendar_events(id) on delete set null;
alter table public.att_fix_requests add column if not exists meeting_start timestamptz;
alter table public.att_fix_requests add column if not exists requested_by uuid references public.profiles(id) on delete set null;
alter table public.att_fix_requests drop constraint if exists att_fix_requests_kind_check;
alter table public.att_fix_requests add constraint att_fix_requests_kind_check check (kind in ('in','out','missing','delete'));

-- Mentor or Lead account (the people who can ask for and approve deleting a student's entry).
create or replace function public.att_is_adult_staff(uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.status = 'active' and p.role in ('mentor','lead'));
$$;

-- Apply a fix (used by approval and auto-approval). New sessions from "missing" fixes count toward the
-- linked meeting, or become tracked hours that are already approved (the fix itself was the approval).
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
  if r.kind = 'missing' or r.session_id is null then
    insert into public.att_sessions (member_id, started_at, ended_at, source, created_by, kind, meeting_event_id, meeting_start,
                                     note, review, reviewed_by, reviewed_at)
    values (r.member_id, a, b, 'fix', actor,
            case when r.meeting_event_id is not null then 'meeting' else 'tracked' end,
            r.meeting_event_id, r.meeting_start,
            case when r.meeting_event_id is null then r.reason end,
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
           ended_at = case when r.kind = 'out' then b else ended_at end,
           auto_closed = case when r.kind = 'out' then false else auto_closed end,
           updated_at = now()
     where id = x.id;
    perform public.att_log(x.id, r.member_id, 'fix_' || r.kind, x.started_at, x.ended_at,
                           coalesce(a, x.started_at), case when r.kind = 'out' then b else x.ended_at end, actor, r.reason);
  end if;
end $$;
revoke execute on function public.att_apply_fix(public.att_fix_requests, timestamptz, timestamptz, uuid) from public, anon, authenticated;

-- Fix request / new time entry. p_event + p_occ link a new entry to a meeting it overlaps.
drop function if exists public.att_request_fix(uuid, text, timestamptz, timestamptz, text);
create or replace function public.att_request_fix(p_session uuid, p_kind text, p_start timestamptz, p_end timestamptz, p_reason text,
                                                  p_event uuid default null, p_occ timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s public.att_settings := public.att_settings_row();
  x public.att_sessions;
  r public.att_fix_requests;
  m public.att_meetings;
  a timestamptz; b timestamptz; delta numeric;
begin
  if not public.att_can('use') then raise exception 'You can''t use Attendance.'; end if;
  if p_kind not in ('in','out','missing') then raise exception 'Unknown fix.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Say briefly why (for example "phone died").'; end if;
  if p_kind = 'missing' then
    a := p_start; b := p_end;
    if a is null then raise exception 'Pick the time you started.'; end if;
    if b is null then raise exception 'Pick the time you finished.'; end if;
    if b > now() + interval '5 minutes' then raise exception 'That ends in the future.'; end if;
    if p_event is not null then
      select * into m from public.att_meetings where event_id = p_event and occ_start = p_occ;
      if not found then raise exception 'That meeting isn''t on the calendar any more.'; end if;
      if not (a < m.ends_at and b > m.starts_at) then raise exception 'Your time doesn''t overlap %.', m.title; end if;
    end if;
  else
    select * into x from public.att_sessions where id = p_session and member_id = uid;
    if not found then raise exception 'That isn''t one of your sessions.'; end if;
    if exists (select 1 from public.att_fix_requests f where f.session_id = x.id and f.status = 'pending') then
      raise exception 'There''s already a request waiting for this session.';
    end if;
    a := case when p_kind = 'in' then p_start else x.started_at end;
    b := case when p_kind = 'out' then p_end else x.ended_at end;
    if p_kind = 'out' and b is null then raise exception 'Pick a check-out time.'; end if;
  end if;
  if a < now() - make_interval(days => s.fix_days) then
    raise exception 'Entries can only go back % days. Ask a Lead to add older ones.', s.fix_days;
  end if;
  perform public.att_check_times(uid, x.id, a, b);

  insert into public.att_fix_requests (member_id, session_id, kind, want_started_at, want_ended_at, reason, meeting_event_id, meeting_start, requested_by)
  values (uid, x.id, p_kind, a, b, left(trim(p_reason), 500), m.event_id, m.occ_start, uid) returning * into r;

  -- Small fixes can approve themselves (Lead setting, off by default).
  delta := case p_kind
    when 'in' then abs(extract(epoch from a - x.started_at)) / 60
    when 'out' then abs(extract(epoch from b - coalesce(x.ended_at, now()))) / 60
    else extract(epoch from b - a) / 60 end;
  if s.auto_approve_minutes > 0 and delta <= s.auto_approve_minutes then
    perform public.att_apply_fix(r, a, b, null);
    update public.att_fix_requests set status = 'approved', decided_at = now(), decision_note = 'Auto-approved (small fix)' where id = r.id;
    return jsonb_build_object('id', r.id, 'auto', true);
  end if;
  return jsonb_build_object('id', r.id, 'auto', false);
end $$;

-- Delete a session: your own right away; a student's by a mentor or Lead becomes a request that
-- another mentor or Lead approves; anyone else's (non-student) by people with edit_sessions.
-- Returns 'deleted' or 'requested'.
create or replace function public.att_delete_session(p_id uuid, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare x public.att_sessions; who public.profiles; uid uuid := auth.uid();
begin
  select * into x from public.att_sessions where id = p_id for update;
  if not found then raise exception 'That entry no longer exists.'; end if;
  if x.member_id = uid then
    update public.att_fix_requests set status = 'cancelled', decided_at = now(),
           decision_note = 'Entry deleted' where session_id = x.id and status = 'pending';
    perform public.att_log(x.id, x.member_id, 'deleted', x.started_at, x.ended_at, null, null, uid, coalesce(nullif(trim(p_reason), ''), 'Deleted by the member'));
    delete from public.att_sessions where id = x.id;
    return 'deleted';
  end if;
  select * into who from public.profiles where id = x.member_id;
  if who.role = 'student' then
    if not public.att_is_adult_staff(uid) then raise exception 'Only mentors and Leads can delete a student''s entry.'; end if;
    if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'Say briefly why it should be deleted.'; end if;
    if exists (select 1 from public.att_fix_requests f where f.session_id = x.id and f.kind = 'delete' and f.status = 'pending') then
      raise exception 'Someone already asked to delete this entry.';
    end if;
    insert into public.att_fix_requests (member_id, session_id, kind, want_started_at, want_ended_at, reason, requested_by)
    values (x.member_id, x.id, 'delete', x.started_at, x.ended_at, left(trim(p_reason), 500), uid);
    return 'requested';
  end if;
  if not public.att_can('edit_sessions') then raise exception 'You can''t delete someone else''s entry.'; end if;
  perform public.att_log(x.id, x.member_id, 'deleted', x.started_at, x.ended_at, null, null, uid, p_reason);
  delete from public.att_sessions where id = x.id;
  return 'deleted';
end $$;

-- Lead edits: deleting a student's session goes through att_delete_session (needs a second person).
create or replace function public.att_edit_session(p_id uuid, p_start timestamptz, p_end timestamptz, p_excluded boolean, p_reason text, p_delete boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare x public.att_sessions;
begin
  if not public.att_can('edit_sessions') then raise exception 'You don''t have permission to edit sessions.'; end if;
  select * into x from public.att_sessions where id = p_id for update;
  if not found then raise exception 'Session not found.'; end if;
  if p_delete then
    perform public.att_delete_session(p_id, p_reason);
    return;
  end if;
  if p_end is not null and p_end <= p_start then raise exception 'Check-out must be after check-in.'; end if;
  if exists (select 1 from public.att_sessions y where y.member_id = x.member_id and y.id <> x.id
              and tstzrange(y.started_at, coalesce(y.ended_at, now()), '[)') && tstzrange(p_start, coalesce(p_end, now()), '[)')) then
    raise exception 'That overlaps another session.';
  end if;
  update public.att_sessions set started_at = p_start, ended_at = p_end, excluded = coalesce(p_excluded, false),
         exclude_reason = case when p_excluded then nullif(trim(coalesce(p_reason, '')), '') end,
         auto_closed = case when p_end is distinct from x.ended_at then false else auto_closed end, updated_at = now()
   where id = x.id;
  perform public.att_log(x.id, x.member_id, 'edited', x.started_at, x.ended_at, p_start, p_end, auth.uid(), p_reason);
end $$;

-- Approve or decline a request. Delete requests: a mentor or Lead other than the one who asked.
create or replace function public.att_decide_fix(p_id uuid, p_decision text, p_start timestamptz default null, p_end timestamptz default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.att_fix_requests; a timestamptz; b timestamptz;
begin
  select * into r from public.att_fix_requests where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'That request was already handled.'; end if;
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
    perform public.att_check_times(r.member_id, r.session_id, a, case when r.kind = 'in' then (select ended_at from public.att_sessions where id = r.session_id) else b end);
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

-- The member or the person who asked can cancel a pending request.
create or replace function public.att_cancel_fix(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.att_fix_requests set status = 'cancelled', decided_at = now()
   where id = p_id and status = 'pending'
     and ((kind <> 'delete' and member_id = auth.uid()) or requested_by = auth.uid());
$$;

-- Mentors and Leads can see pending delete requests (to approve them) even without the approve perm.
drop policy if exists "read delete requests" on public.att_fix_requests;
create policy "read delete requests" on public.att_fix_requests for select
  using (kind = 'delete' and public.att_is_adult_staff());
