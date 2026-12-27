-- 0099: makes the Documentation inbox count fast. The portal home, My Dashboard and Documentation all wait for it.
-- Before, every file in the list looked up your permissions, and whether you may see it, all over again. Now that's
-- done once for the whole list. Who sees what, and what counts as waiting, is exactly as before (0084).
-- Safe to run more than once. If 0084 is ever run again, run this again after it.
create or replace function public.doc_inbox_ids()
returns table (id uuid, why text) language sql stable security definer set search_path = public as $$
  -- A new Drive file nobody labeled, a page nobody checked, a doc past its date.
  with me as materialized (
    select p.id, p.subteams, public.doc_can('organize') as organize, public.doc_can('organize_subteam') as organize_subteam,
           public.doc_can('write') as write, public.doc_can('check') as checks
      from public.profiles p where p.id = auth.uid()),
  seen as materialized (
    select i.id, i.kind, i.subteam, i.created_by, i.owner_id, i.checked_at, i.check_by,
           i.kind = 'drive' and not exists (select 1 from public.doc_item_topics t where t.item_id = i.id) as unlabeled
      from public.doc_visible() v(id) join public.doc_items i on i.id = v.id
     where i.kind <> 'media' and i.replaced_by is null)
  select s.id, case when s.unlabeled then 'topic' else 'check' end
    from seen s, me
   where (s.unlabeled
          -- the same rule as doc_edits(); doc_visible() already made sure they can see it
          and (me.organize or (me.organize_subteam and s.subteam = any (me.subteams))
               or (me.write and (s.created_by = me.id or s.owner_id = me.id))))
      or (((s.kind = 'page' and s.checked_at is null) or s.check_by < current_date) and me.checks);
$$;
