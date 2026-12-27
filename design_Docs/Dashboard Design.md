# My Dashboard and Team Dashboard: how it's built

The full design with mockups: https://claude.ai/artifact/6raqCqckuZ8m3SW1FZPPBH (graphs and grid sizes were added after it).
Setup: `DASHBOARD-SETUP.md`.

## Decisions

- Widgets snap to a grid (12 columns on computers, 2 on phones). Structure sorts them into columns.
- Grid sizes Small, Medium, Large change row height, gaps and text. Phones start on Small, computers on Medium.
- Phones and computers keep separate layouts of the same widgets.
- Team page editors: Team Captains, mentors and Leads. Sub-Team Leads can be switched on. Parents can see it unless a Lead turns that off.
- The apps still open first after sign-in. Each member can pick the dashboard instead in Settings → My settings.
- The team page has Publish and keeps the last 20 versions. One person edits at a time.
- Custom widgets are made of blocks, and their buttons do things from a fixed list. No code.

## Where things are

| Part | File |
| --- | --- |
| Swipe and edge clicks | `components/HomeDeck.tsx` |
| Widget, number, graph and block lists, sizes, grid math, starting pages | `lib/dashboard.ts` |
| Loading and saving in the browser | `lib/dashboard-client.ts` |
| Page, grid, widgets, graphs, builder | `app/portal/dashboard/_components/` |
| Sending alerts | `lib/dashboard-notify.ts`, `app/api/dashboard/alerts/route.ts`, `lib/background-jobs.ts` |
| Tables and rules | `supabase/migrations/0097_dashboard.sql` |

## Adding a widget or a graph

1. Add it to `WIDGETS`, `NUMS`, `CHARTS` or `LISTS` in `lib/dashboard.ts`.
2. Add its data to `dash_src` / `dash_num` / `dash_chart` in a new migration, and its permission to `dash_src_ok`.
   Always check the app's own permission there: it is what keeps a shared page from showing too much.
3. A new kind of widget also needs its view in `_components/views.tsx`. New numbers and graphs need no new view.
