-- 0131: the big "You're checked in" / "You're checked out" screen.
-- Run after 0130. Safe to run more than once.
--
-- * att_settings.celebrate: 'fun' (platypus and confetti), 'medium' (a check mark with a few
--   gold sparks), 'minimal' (just a check mark) or 'off'.
-- * att_kiosk_moments: who just checked in or out by scanning a kiosk, so that kiosk's own screen can
--   show it too. Only meeting check-ins (never tracked hours), and nothing is kept longer than an hour.
-- * "Find my name" isn't written there: the kiosk already knows, and shows it by itself.

alter table public.att_settings add column if not exists celebrate text not null default 'fun';
alter table public.att_settings drop constraint if exists att_settings_celebrate_chk;
alter table public.att_settings add constraint att_settings_celebrate_chk check (celebrate in ('fun','medium','minimal','off'));

create table if not exists public.att_kiosk_moments (
  id bigserial primary key,
  kiosk_id uuid not null references public.att_kiosks(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  what text not null check (what in ('in','out')),
  at timestamptz not null default now()
);
create index if not exists att_kiosk_moments_idx on public.att_kiosk_moments (kiosk_id, at desc);
-- Only the functions below touch it.
alter table public.att_kiosk_moments enable row level security;
revoke all on public.att_kiosk_moments from public, anon, authenticated;

create or replace function public.att_kiosk_moment(p_kiosk uuid, p_source text, uid uuid, p_what text)
returns void language sql security definer set search_path = public as $$
  delete from public.att_kiosk_moments where at < now() - interval '1 hour';
  insert into public.att_kiosk_moments (kiosk_id, member_id, what)
  select p_kiosk, uid, p_what where p_kiosk is not null and p_source = 'kiosk';
$$;
revoke execute on function public.att_kiosk_moment(uuid, text, uuid, text) from public, anon, authenticated;

-- As in 0030, and tells the kiosk about a scan.
create or replace function public.att_punch(uid uuid, p_action text, p_source text, p_kiosk uuid, p_online boolean, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare open_s public.att_sessions; mins numeric; m public.att_meetings; closed jsonb;
begin
  select * into open_s from public.att_sessions where member_id = uid and ended_at is null for update;
  if p_action = 'in' then
    m := public.att_meeting_window(uid, now());
    if open_s.id is not null then
      -- Already in. A tracked session running when a meeting opens is ended so the
      -- meeting check-in can start; the member still writes up the tracked part.
      if open_s.kind = 'tracked' and m.event_id is not null then
        mins := extract(epoch from now() - open_s.started_at) / 60;
        if mins < 2 then
          delete from public.att_sessions where id = open_s.id;
        else
          update public.att_sessions set ended_at = now(), updated_at = now() where id = open_s.id returning * into open_s;
          closed := public.att_session_json(open_s);
        end if;
      else
        return jsonb_build_object('ok', true, 'already', true, 'session', public.att_session_json(open_s));
      end if;
    end if;
    if m.event_id is not null then
      insert into public.att_sessions (member_id, source, kiosk_id, online, created_by, kind, meeting_event_id, meeting_start)
      values (uid, p_source, p_kiosk, coalesce(p_online, false), p_actor, 'meeting', m.event_id, m.occ_start)
      returning * into open_s;
      perform public.att_kiosk_moment(p_kiosk, p_source, uid, 'in');
    else
      -- Outside meeting time: tracked hours. Started by a mentor/Lead for someone
      -- else, it is approved by them; otherwise it waits for a write-up.
      insert into public.att_sessions (member_id, source, kiosk_id, online, created_by, kind, review, reviewed_by, reviewed_at)
      values (uid, p_source, p_kiosk, coalesce(p_online, false), p_actor, 'tracked',
              case when p_actor is distinct from uid then 'approved' else 'needs_note' end,
              case when p_actor is distinct from uid then p_actor end,
              case when p_actor is distinct from uid then now() end)
      returning * into open_s;
    end if;
    return jsonb_build_object('ok', true, 'kind', open_s.kind, 'session', public.att_session_json(open_s), 'closed_tracked', closed,
                              'meeting', case when m.event_id is not null then m.title end);
  elsif p_action = 'out' then
    if open_s.id is null then return jsonb_build_object('ok', true, 'already', true); end if;
    if open_s.kind = 'meeting' then perform public.att_kiosk_moment(p_kiosk, p_source, uid, 'out'); end if;
    mins := extract(epoch from now() - open_s.started_at) / 60;
    if mins < 2 then
      delete from public.att_sessions where id = open_s.id;
      return jsonb_build_object('ok', true, 'dropped', true, 'kind', open_s.kind, 'minutes', round(mins, 1));
    end if;
    update public.att_sessions set ended_at = now(), updated_at = now() where id = open_s.id returning * into open_s;
    if p_actor is distinct from uid then
      perform public.att_log(open_s.id, uid, 'checked_out_by', null, null, open_s.started_at, open_s.ended_at, p_actor, null);
    end if;
    return jsonb_build_object('ok', true, 'kind', open_s.kind, 'review', open_s.review, 'minutes', round(mins), 'session', public.att_session_json(open_s));
  end if;
  raise exception 'Unknown action.';
end $$;
revoke execute on function public.att_punch(uuid, text, text, uuid, boolean, uuid) from public, anon, authenticated;

-- As in 0029, plus celebrate and the last 15 seconds of moments (first names only).
create or replace function public.att_kiosk_state(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.att_kiosks := public.att_kiosk_by_token(p_token);
  s public.att_settings := public.att_settings_row();
  today date := (now() at time zone 'America/Chicago')::date;
begin
  if k.id is null then return jsonb_build_object('ok', false, 'error', 'unpaired'); end if;
  if k.last_seen_at is null or k.last_seen_at < now() - interval '2 minutes' then
    update public.att_kiosks set last_seen_at = now() where id = k.id;
  end if;
  return jsonb_build_object(
    'ok', true,
    'now', extract(epoch from now()),
    'kiosk', jsonb_build_object('id', k.id, 'name', k.name, 'paused', k.paused, 'qr_seconds', s.qr_seconds,
                                'code_secret', k.code_secret,
                                'search', public.att_kiosk_search_mode(k), 'staff_pin', k.staff_pin_hash is not null),
    'celebrate', s.celebrate,
    'moments', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'what', q.what, 'at', q.at,
               'name', coalesce(nullif(trim(p.preferred_name), ''), split_part(trim(coalesce(p.full_name, p.username)), ' ', 1))) order by q.id)
        from public.att_kiosk_moments q join public.profiles p on p.id = q.member_id
       where q.kiosk_id = k.id and q.at > now() - interval '15 seconds'), '[]'::jsonb),
    'deck', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', public.att_short_name(p), 'role', p.role,
               'subteam', p.subteams[1], 'avatar', p.avatar_config, 'started_at', x.started_at, 'online', x.online)
               order by x.started_at desc)
        from public.att_sessions x join public.profiles p on p.id = x.member_id
       where x.ended_at is null and p.status = 'active'), '[]'::jsonb),
    'away', coalesce((
      select jsonb_agg(distinct jsonb_build_object('name', public.att_short_name(p), 'kind', a.kind, 'at', a.at_time))
        from public.att_away a join public.profiles p on p.id = a.member_id
       where a.kind <> 'online'
         and ((a.occurrence_start is not null and (a.occurrence_start at time zone 'America/Chicago')::date = today)
           or (a.date_from is not null and today between a.date_from and a.date_to))), '[]'::jsonb));
end $$;

notify pgrst, 'reload schema';
