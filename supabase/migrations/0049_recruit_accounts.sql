-- 0049: turn a Join Us interest form into a portal account.
--
-- A Lead can, from Portal → Recruiting:
--   * create the account for the recruit (profile filled in from the form), or
--   * email them an invite link to /portal/signup?invite=<token>, which prefills the
--     signup form, links the new account to the form and pre-approves it.
-- When a linked member opens Profile, they're asked whether to fill their profile
-- from the form (prefill_state records their answer).
--
-- Run after 0048. Safe to run more than once.

alter table public.recruiting_inquiries
  add column if not exists account_id uuid references public.profiles(id) on delete set null,
  add column if not exists invite_token text,
  add column if not exists invited_at timestamptz,
  add column if not exists invited_by uuid references public.profiles(id) on delete set null,
  add column if not exists prefill_state text,
  add column if not exists prefill_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recruiting_inquiries_prefill_state_check') then
    alter table public.recruiting_inquiries
      add constraint recruiting_inquiries_prefill_state_check check (prefill_state in ('used', 'dismissed'));
  end if;
end $$;

create unique index if not exists recruiting_inquiries_invite_token_idx
  on public.recruiting_inquiries (invite_token) where invite_token is not null;
create index if not exists recruiting_inquiries_account_idx
  on public.recruiting_inquiries (account_id) where account_id is not null;
create index if not exists recruiting_inquiries_email_lower_idx
  on public.recruiting_inquiries (lower(email));
