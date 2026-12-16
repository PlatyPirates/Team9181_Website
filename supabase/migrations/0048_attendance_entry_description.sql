-- 0048: Description of what was done on a manual time entry ("Add a time entry").
-- * att_fix_requests.description: required (5+ characters) for new entries, shown to the approver.
-- * On approval the description becomes the new session's note (the write-up shown in My hours),
--   for meeting-linked entries too. Older entries without one still fall back to the reason.
-- Run after 0040. Safe to run again.

alter table public.att_fix_requests add column if not exists description text;
do $$ begin
  alter table public.att_fix_requests add constraint att_fix_requests_description_chk check (description is null or length(description) <= 1000);
exception when duplicate_object then null; end $$;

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
           ended_at = case when r.kind = 'out' then b else ended_at end,
           auto_closed = case when r.kind = 'out' then false else auto_closed end,
           updated_at = now()
     where id = x.id;
    perform public.att_log(x.id, r.member_id, 'fix_' || r.kind, x.started_at, x.ended_at,
                           coalesce(a, x.started_at), case when r.kind = 'out' then b else x.ended_at end, actor, r.reason);
  end if;
end $$;
revoke execute on function public.att_apply_fix(public.att_fix_requests, timestamptz, timestamptz, uuid) from public, anon, authenticated;

-- Adds p_description (the old 7-argument version is dropped so callers can't skip it).
drop function if exists public.att_request_fix(uuid, text, timestamptz, timestamptz, text, uuid, timestamptz);
create or replace function public.att_request_fix(p_session uuid, p_kind text, p_start timestamptz, p_end timestamptz, p_reason text,
                                                  p_event uuid default null, p_occ timestamptz default null,
                                                  p_description text default null)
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
    if length(trim(coalesce(p_description, ''))) < 5 then raise exception 'Write a few words about what you did.'; end if;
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

  insert into public.att_fix_requests (member_id, session_id, kind, want_started_at, want_ended_at, reason, meeting_event_id, meeting_start, requested_by, description)
  values (uid, x.id, p_kind, a, b, left(trim(p_reason), 500), m.event_id, m.occ_start, uid,
          case when p_kind = 'missing' then left(trim(p_description), 1000) end) returning * into r;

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
grant execute on function public.att_request_fix(uuid, text, timestamptz, timestamptz, text, uuid, timestamptz, text) to authenticated;
