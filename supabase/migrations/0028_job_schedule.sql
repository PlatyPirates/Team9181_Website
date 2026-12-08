-- Lighter background jobs and cacheable training content (2026-12-08).
-- Run after 0027_training_v3.sql. Safe to run more than once.
--
-- 1. Training settings get two "check more often" switches. Off (the default):
--    badge alerts and due/overdue alerts + the assigner digest go out in one
--    pass a day, at the first cron run after 4 PM Chicago time. On: badge
--    alerts go out on every cron run (10 min) and due alerts on every run
--    between 4 and 9 PM, like before.
-- 2. cron_daily_runs remembers which once-a-day jobs already ran today.
-- 3. trn_published_content: the learner view of a module's live version, for
--    the server's shared cache (service role only; pages check access first).

alter table public.trn_settings
  add column if not exists badge_alerts_frequent boolean not null default false,
  add column if not exists due_alerts_frequent boolean not null default false;

create table if not exists public.cron_daily_runs (
  job text primary key,
  last_day date not null,
  last_at timestamptz not null default now()
);
alter table public.cron_daily_runs enable row level security;
-- No policies: only the service role (cron route) reads or writes it.

-- True once per Chicago day, on the first call at or after p_hour (0-23).
create or replace function public.claim_daily_job(p_job text, p_hour int default 16)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  local_now timestamp := now() at time zone 'America/Chicago';
  today date := local_now::date;
  got int;
begin
  if extract(hour from local_now) < p_hour then return false; end if;
  insert into public.cron_daily_runs (job, last_day, last_at) values (p_job, today, now())
  on conflict (job) do update set last_day = excluded.last_day, last_at = excluded.last_at
    where public.cron_daily_runs.last_day < excluded.last_day;
  get diagnostics got = row_count;
  return got > 0;
end $$;
revoke execute on function public.claim_daily_job(text, int) from public, anon, authenticated;

create or replace function public.trn_published_content(mod uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version_id', v.id, 'version', v.version, 'published_at', v.published_at,
                            'content', public.trn_resolve_embeds(public.trn_strip_keys(v.content)))
    from public.trn_modules m join public.trn_module_versions v on v.id = m.published_version_id
   where m.id = mod;
$$;
revoke execute on function public.trn_published_content(uuid) from public, anon, authenticated;
