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
- The team page has two sides, Every day and Event day, saved together in one layout: `layout.items` holds both sides' widgets and
  `layout.day` says which ones are on the event side. That way every older rule about what a page may show still covers all of it.
- A TV gets its data from `dash_tv`, which only answers a fixed list of keys. A new widget stays off TVs until it's added there.

## Where things are

| Part | File |
| --- | --- |
| Swipe and edge clicks | `components/HomeDeck.tsx` |
| The copy kept on the device | `lib/dashboard-kept.ts`, used by `usePage()` in `lib/dashboard-client.ts` |
| App list on the left (computers only) | `components/PortalSidebar.tsx` |
| Widget, number, graph and block lists, sizes, grid math, starting pages | `lib/dashboard.ts` |
| Loading and saving in the browser | `lib/dashboard-client.ts` |
| Page, grid, widgets, graphs, builder | `app/portal/dashboard/_components/` |
| Sending alerts | `lib/dashboard-notify.ts`, `app/api/dashboard/alerts/route.ts`, `lib/background-jobs.ts` |
| Competition, polls, shout-outs, countdown and weather widgets | `_components/live.tsx`, `_components/Compare.tsx` |
| How countdowns and timers look | `lib/countdown.ts` (units, fonts, settings), `_components/Big.tsx` (layout, sizes to fit) |
| TV page | `app/team-tv/` |
| Weather, address and drive lookups | `lib/dashboard-trip.ts`, `app/api/dashboard/trip/route.ts` |
| Tables and rules | `supabase/migrations/0097_dashboard.sql`, then `0098_dashboard_live.sql` (redefines `dash_data`, `dash_src_ok`, `dash_check`) |

## Adding a widget or a graph

1. Add it to `WIDGETS`, `NUMS`, `CHARTS` or `LISTS` in `lib/dashboard.ts`.
2. Add its data to `dash_live_src` / `dash_src` / `dash_num` / `dash_chart` in a new migration, and its permission to `dash_src_ok`.
   Always check the app's own permission there: it is what keeps a shared page from showing too much.
3. A new kind of widget also needs its view in `_components/views.tsx`. New numbers and graphs need no new view.
