-- 0041: Profile > Records "Dues paid for season" holds a dollar amount (with cents), not a year.
-- Run after 0008. Safe to run again.

alter table public.profile_admin
  alter column dues_paid_season type numeric(10,2) using dues_paid_season::numeric(10,2);

comment on column public.profile_admin.dues_paid_season is 'Dues paid this season, in US dollars.';
