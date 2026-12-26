-- Scouting: team pages. Keeps where a team is from, its robot picture and the official scores from pasted lists.
-- Run after 0077. Safe to run twice. If 0075 is ever run again, run 0076, 0077 and this again after it.

alter table public.sct_teams add column if not exists place text;
alter table public.sct_teams add column if not exists photo_url text;
alter table public.sct_teams add column if not exists logo_url text;
alter table public.sct_matches add column if not exists red_score int;
alter table public.sct_matches add column if not exists blue_score int;

create or replace function public.sct_link(p text)
returns text language sql immutable set search_path = public as $$
  select case when p ~ '^https://[^\s"<>]+$' and length(p) <= 500 then p end;
$$;

-- p_teams: [[118, "Robonauts", "Houston, Texas, USA", "https://robot picture", "https://logo"], …]; replaces the list.
-- A team that comes without its place or pictures keeps the ones it has.
create or replace function public.sct_teams_save(p_event uuid, p_teams jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  delete from public.sct_teams s where s.event_id = p_event and not exists (select 1 from jsonb_array_elements(p_teams) t where (t->>0)::int = s.team);
  insert into public.sct_teams (event_id, team, name, place, photo_url, logo_url)
  select p_event, (t->>0)::int, max(nullif(trim(t->>1), '')), max(left(nullif(trim(t->>2), ''), 120)), max(public.sct_link(t->>3)), max(public.sct_link(t->>4))
  from jsonb_array_elements(p_teams) t group by (t->>0)::int
  on conflict (event_id, team) do update set name = excluded.name, place = coalesce(excluded.place, sct_teams.place),
    photo_url = coalesce(excluded.photo_url, sct_teams.photo_url), logo_url = coalesce(excluded.logo_url, sct_teams.logo_url);
end $$;

-- p_matches: [["q14", [r1,r2,r3,b1,b2,b3], "Fri 9:00 AM", [80, 203]], …]; the scores are optional, and saved ones stay when they're
-- left out. Adds and updates; p_clear drops the matches that aren't in the list.
create or replace function public.sct_matches_save(p_event uuid, p_matches jsonb, p_clear boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sct_need('manage_event');
  if p_clear then
    delete from public.sct_matches m where m.event_id = p_event and not exists (select 1 from jsonb_array_elements(p_matches) x where x->>0 = m.key);
  end if;
  insert into public.sct_matches (event_id, key, teams, time_label, red_score, blue_score)
  select p_event, x->>0, array(select v::int from jsonb_array_elements_text(x->1) with ordinality a(v, n) order by n), nullif(trim(x->>2), ''), (x->3->>0)::int, (x->3->>1)::int
  from jsonb_array_elements(p_matches) x
  on conflict (event_id, key) do update set teams = excluded.teams, time_label = excluded.time_label,
    red_score = coalesce(excluded.red_score, sct_matches.red_score), blue_score = coalesce(excluded.blue_score, sct_matches.blue_score);
  insert into public.sct_teams (event_id, team)
  select distinct p_event, unnest(m.teams) from public.sct_matches m where m.event_id = p_event
  on conflict do nothing;
end $$;

-- Everything about an event's teams that isn't a scouting entry.
create or replace function public.sct_team_list(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.sct_need('see_data');
  return jsonb_build_object(
    'teams', (select coalesce(jsonb_agg(jsonb_build_object('team', t.team, 'name', t.name, 'place', t.place, 'photo', t.photo_url, 'logo', t.logo_url) order by t.team), '[]') from public.sct_teams t where t.event_id = p_event),
    'matches', (select coalesce(jsonb_agg(jsonb_build_array(m.key, to_jsonb(m.teams), m.time_label, case when m.red_score is not null and m.blue_score is not null then jsonb_build_array(m.red_score, m.blue_score) end)
        order by position(left(m.key, 1) in 'pqe'), substr(m.key, 2)::int), '[]') from public.sct_matches m where m.event_id = p_event));
end $$;

revoke execute on function public.sct_link(text), public.sct_teams_save(uuid, jsonb), public.sct_matches_save(uuid, jsonb, boolean), public.sct_team_list(uuid) from public, anon, authenticated;
grant execute on function public.sct_teams_save(uuid, jsonb), public.sct_matches_save(uuid, jsonb, boolean), public.sct_team_list(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
