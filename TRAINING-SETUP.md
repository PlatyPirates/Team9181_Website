# Training app setup (v1)

1. `npm install` (adds the Tiptap editor packages and highlight.js).
2. In Supabase → SQL editor, run `supabase/migrations/0025_training.sql` (after 0024). It creates the `trn_*` tables,
   the permission grid, and the private Storage bucket `training`. Safe to run twice.
3. No new environment variables.

## Who can do what (defaults, change them in Training → Permissions)

| Role | Take | Write drafts | Publish | See progress |
| --- | --- | --- | --- | --- |
| Lead / Team Admin | yes | any area | any area | everyone |
| Finance Lead | yes | Business | Business | Business modules |
| Mentor with an area | yes | their area | their area | their area + their subteams |
| Mentor without an area | yes | after a Lead adds an area | same | their subteams |
| Captain / Sub-Team Lead | yes | their subteams' areas (drafts go to review) | no | their subteams |
| Student | yes | no | no | own |
| Parent | no | no | no | linked students |

Areas: Programming, Mechanical, Build, Business, Media, Drive Team (from `lib/roles.ts`), plus General and Safety.
Give someone an extra area in Training → Areas (e.g. Safety for the shop mentor).

## Try it

1. As a Lead: Training → Write → New module. Add sections and blocks; it autosaves.
2. Preview as student, then Publish.
3. As a student: Training → Catalog → open it. Each section counts once it's open a few seconds and scrolled to the end.
