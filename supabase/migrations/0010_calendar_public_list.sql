-- "Public Events" categories: events in these categories (that are also on the
-- Public Calendar) are listed below the calendar on the public site, about a
-- year ahead, so visitors can save the date for competitions and outreach.
-- Run after 0009_team_admin_alumni.sql. Safe to re-run.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'calendar_categories' and column_name = 'public_list'
  ) then
    alter table public.calendar_categories add column public_list boolean not null default false;

    -- Starter picks, only on the first run so a re-run never undoes a Lead's choice.
    -- Leads change these on Calendar > Admin > Categories.
    update public.calendar_categories
       set public_list = true
     where lower(name) in ('outreach', 'competition', 'recruitment');
  end if;
end $$;

comment on column public.calendar_categories.public_list is
  'Show this category''s public events in the "Upcoming events" list on the public calendar page.';
