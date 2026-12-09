-- 0032: how Attendance shows hours (Lead setting in Attendance > Settings > Hours).
-- hours_format: 'decimal' (12.25 h) or 'hm' (12h 15m); hours_decimals: 0–3 places for decimal.
-- Safe to run again. Until it runs, the app shows decimal hours with 2 places,
-- but saving Attendance settings fails, so run it before saving settings.

alter table public.att_settings add column if not exists hours_format text not null default 'decimal';
alter table public.att_settings add column if not exists hours_decimals smallint not null default 2;
alter table public.att_settings drop constraint if exists att_settings_hours_format_chk;
alter table public.att_settings add constraint att_settings_hours_format_chk
  check (hours_format in ('decimal','hm') and hours_decimals between 0 and 3);
