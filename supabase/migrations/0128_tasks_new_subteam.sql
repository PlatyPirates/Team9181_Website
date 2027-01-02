-- Tasks: "+ New sub-team" makes a board listed under Sub-teams (kind 'sub'), or under Other boards with that box ticked (kind 'board').
-- Boards made before this stay under Other boards; untick the box in a board's settings to move it.
-- Run after 0127. Safe to run twice. Covers all of 0123 too. If 0066 or 0123 is ever run again, run this one again after it.

alter table public.tsk_boards drop constraint if exists tsk_boards_kind_check;
alter table public.tsk_boards add constraint tsk_boards_kind_check check (kind in ('subteam','sub','board','project'));

-- p: {id?, kind: 'board' | 'project' (new ones only), other: true | false (Other boards or Sub-teams; not for projects),
--     name, subteam?, color, review, staff_only, managers: [uuid]}
create or replace function public.tsk_save_board(p jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare b public.tsk_boards; i uuid := (nullif(p->>'id', ''))::uuid; sl text; base text; n int := 1;
begin
  if not public.tsk_can('boards') then raise exception 'You can''t set up boards.'; end if;
  if coalesce(trim(p->>'name'), '') = '' then raise exception 'Give the board a name.'; end if;
  if coalesce((p->>'staff_only')::boolean, false) and not public.tsk_is_staff() then raise exception 'Only a mentor or Lead can make a board private to mentors and Leads.'; end if;
  if i is null then
    base := trim(both '-' from left(regexp_replace(lower(trim(p->>'name')), '[^a-z0-9]+', '-', 'g'), 40));
    if base = '' then base := 'board'; end if;
    sl := base;
    while exists (select 1 from public.tsk_boards where slug = sl) loop n := n + 1; sl := base || '-' || n; end loop;
    insert into public.tsk_boards (slug, name, kind, subteam, season, color, review_required, staff_only, created_by)
    values (sl, left(trim(p->>'name'), 60), case when p->>'kind' = 'board' then case when p->>'other' = 'false' then 'sub' else 'board' end else 'project' end, nullif(p->>'subteam', ''), public.tsk_season(), coalesce(p->>'color', '#0891b2'),
            coalesce((p->>'review')::boolean, (select review_project from public.tsk_settings)), coalesce((p->>'staff_only')::boolean, false), auth.uid()) returning * into b;
  else
    select * into b from public.tsk_boards where id = i;
    if not found or not public.tsk_sees(i) then raise exception 'That board is gone.'; end if;
    update public.tsk_boards set name = left(trim(p->>'name'), 60),
      kind = case when kind in ('sub','board') and p ? 'other' then case when p->>'other' = 'true' then 'board' else 'sub' end else kind end,
      color = coalesce(p->>'color', color),
      subteam = case when kind <> 'subteam' then nullif(p->>'subteam', '') else subteam end,
      review_required = coalesce((p->>'review')::boolean, review_required), staff_only = coalesce((p->>'staff_only')::boolean, staff_only) where id = i;
    sl := b.slug;
  end if;
  if p ? 'managers' then
    delete from public.tsk_board_members where board_id = b.id;
    insert into public.tsk_board_members (board_id, member_id)
    select b.id, pr.id from public.profiles pr where pr.id::text in (select jsonb_array_elements_text(p->'managers')) and pr.status = 'active' and pr.role <> 'parent';
  end if;
  return sl;
end $$;
