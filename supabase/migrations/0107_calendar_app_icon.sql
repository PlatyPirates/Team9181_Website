-- 0107: lets Leads change the Calendar app's icon (Settings > App settings > Website > App icons).
-- Run after 0101 and 0104. Safe to run more than once. Installing the Calendar works without it, with the standard icon.
do $$ begin
  if to_regclass('public.app_icons') is not null then
    alter table public.app_icons drop constraint if exists app_icons_app_check;
    alter table public.app_icons add constraint app_icons_app_check check (app in ('tab', 'site', 'calendar', 'kiosk', 'pit', 'crew', 'tasks-tv', 'team-tv'));
  end if;
end $$;
