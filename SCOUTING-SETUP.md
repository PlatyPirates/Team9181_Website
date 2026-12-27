# Competition and scouting setup

In the portal the app is called **Competition**. Its tabs are Match day, Scouting (progress, shifts, entries), Strategy (dashboard, match plan, picklist), Teams, Pit screen and Admin (events, season packs, tablets, permissions).

Scouting replaces the "Coming soon" placeholder at `/portal/scouting` and adds the offline scouting app at `/scout`.
Design doc: `design_Docs/Scouting App Design.md`. Phases 1 to 3 (Collect, Combine, Pick) are built. Phase 4, the Android and iPhone apps, comes after the season.

## 1. Database

Run `supabase/migrations/0075_scouting.sql` in the Supabase SQL editor (after 0074). It is safe to run twice.
**Run it before the new code goes live**: until then the Scouting pages only show an error.

It adds the `sct_*` tables and functions and a private `scouting` storage bucket for robot photos.
It also updates the shared `file_can` function, so if you ever run 0044 or 0066 again, run 0075 again after it.

Then run `supabase/migrations/0076_scouting_icon.sql` (the App icon setting), also safe to run twice. If you ever run 0075 again, run 0076 again after it.

Then run `supabase/migrations/0077_scouting_match_day.sql` (the Match day panel). It's safe to run twice too, and also goes again after 0075.

Then run `supabase/migrations/0078_scouting_teams.sql` (team pages), the same way.

Then run `supabase/migrations/0079_scouting_link.sql` (competitions shared with Team Events), the same way. Run it **before** the code that uses it goes live.

Then run `supabase/migrations/0080_scouting_pit.sql` (the pit screen and batteries), the same way.

Then run `supabase/migrations/0081_scouting_stream.sql` (the live stream on the pit screen), the same way.

Then run `supabase/migrations/0082_scouting_pit_setup.sql` (the Pit screen page and its PINs), the same way.

Then run `supabase/migrations/0083_scouting_strategy.sql` (official scores, shifts, dashboard, match plans and the picklist), the same way.

Then run `supabase/migrations/0094_scouting_clock.sql` (estimated queue times), the same way.

Then run `supabase/migrations/0095_scouting_live.sql` (instant Nexus updates), the same way.

Then run `supabase/migrations/0096_scouting_nexus_link.sql` (linking with the Nexus QR code), the same way.

Then run `supabase/migrations/0104_pit_crew.sql` (Pit Crew and the Drive Team badge), after 0103 and before you deploy the code that comes with it. Run it again if you ever run 0075, 0080, 0082, 0084 or 0097 again.

There are no new packages or scheduled jobs. These environment variables are optional: `TBA_AUTH_KEY` (teams, schedule and scores), `FRC_API_USERNAME` and `FRC_API_TOKEN` (the backup for it), and `NEXUS_API_KEY` (live queue times).

### Teams, schedule and scores from The Blue Alliance (recommended)

1. Sign in at https://www.thebluealliance.com/account and make a **Read API Key**.
2. Add it as `TBA_AUTH_KEY` wherever the site runs. Never put the key in the code.
   - **Vercel:** Settings → Environment Variables, for Production and Preview, then redeploy.
   - **NAS (Docker):** a line `TBA_AUTH_KEY=your-key` in `app.env`, then `docker compose up -d`.
3. In Competition → Admin → Events, enter the event's code (such as `TXSPA`, or `2026TXCLE` for a certain year) and press **Fill in the name and dates**. Pick the season pack, save, then press **Get it now**.

On event days it checks for new scores every few minutes, as long as someone has a Competition page, the pit screen or the scouting app open online.
At the event, the QR code on our Nexus team handout works too: press **Scan the Nexus QR code** on a new event, or use a picture of it.
If the current event has no event code yet, anyone who can open Competition can scan it on Match day instead, and so can the pit screen. A phone's camera, a picture or a handheld scanner all work.

Our team's code is kept with the event. Members who can open Competition can show it on Match day to sign up for Nexus's own alerts. It works like a password for our team in Nexus, so don't post it anywhere. The pit screen never shows it, and people who manage events can remove it.

Pasting a schedule still works, and typing scores in under **Collect** covers events that nobody publishes.

Backup, for when The Blue Alliance is down: ask FIRST for a free account at https://frc-events.firstinspires.org/services/API,
then add the user name and token they email you as `FRC_API_USERNAME` and `FRC_API_TOKEN`.

If "Our counts and the official scores" looks wrong for a new game, open the season pack's **Official score** tab and pick which parts to compare.

### Live queue times (optional)

The Match day panel shows our next match, our color and our partners from the schedule. With a free Nexus key it also shows live queue times.

1. Get a key at https://frc.nexus/api.
2. Add it wherever the site runs. Never put the key in the code.
   - **Vercel:** open the project → Settings → Environment Variables. Add `NEXUS_API_KEY` for Production and Preview, then redeploy.
   - **NAS (Docker):** add a line `NEXUS_API_KEY=your-key` to `app.env`, next to `docker-compose.yml`, then run `docker compose up -d` there. It's read when the container starts, so the image doesn't need rebuilding.
3. In Competition → Admin → Events, give the current event its event code and its first and last day. Live times run from the day before to the day after.

**Instant updates.** Without this, a change shows within about a minute and a half. With it, screens change within seconds and we ask Nexus less often.

1. At https://frc.nexus/api, add a webhook for team 9181 (or for one event) with the address `https://www.team9181.org/api/scouting/live`.
2. Copy the token Nexus shows you and add it as `NEXUS_WEBHOOK_TOKEN`, in the same place as `NEXUS_API_KEY`, then redeploy or restart. If you have two webhooks with different tokens, put a comma between them.

One webhook is enough. Vercel and the NAS share the database, so whichever copy of the site Nexus calls, the screens on both hear about it. That copy needs a public `https` address.

To try it without a real event, use your demo code from the Nexus page (it starts with "demo") as the event code.
Live times only show when the event itself uses Nexus.

Without Nexus, the times are estimates (marked with ~): queue 15 minutes before the match and on deck 7 minutes before, worked out from the planned times.
When the event runs early or late, press **Running early or late?** on the pit screen or on Match day, pick a match and enter when it started. The matches after it move by the same amount. A break takes up to half its length off a delay, and each day starts on time again.
With a Blue Alliance key, the start of the latest match also comes in by itself when The Blue Alliance has it. The newest start time wins.

## 2. Before an event (a Lead, in the portal)

1. **Season packs**: make one from the 2026 game, change the questions, then publish it. Make the 2027 pack after kickoff.
2. **Events**: make the competition in Team Events with "Set it up in the Competition app too" ticked, or make it here with "Add it to Team Events too" ticked. When it moves or is renamed in Team Events, the scouting event follows, unless you gave it other dates or another name. Then choose its pack, and make it the current event. Paste the team list, and the match schedule when it's out. Both also take files with column names, such as `team_number,team_name,city,state_prov,country,robot_image_url` and `match_key,…,red1,…,blue3,red_score,blue_score`. Paste the schedule again later to add scores.
3. **Tablets**: add each team tablet to get its 6-digit code.
4. **App icon** (at the bottom of Tablets): pick the Home Screen picture before setting devices up. On devices that already have the app, Android can take a day or more to change it, and an iPad or iPhone needs the app removed and added again. Send every entry first.
5. **Permissions**: check who can scout, see data and set things up. Parents can scout but can't see the data by default.

## 3. Each device, once, on Wi-Fi

1. Open `/scout` on the live website. iPad and iPhone: use Safari. Android: use Chrome.
2. Add it to the Home Screen, then open it **from the icon**. An iPad keeps separate data for the icon and for Safari.
3. Team tablet: type its 6-digit code. Own phone or laptop: sign in to the portal.
4. On **Device**, wait for "✓ Ready for offline".

Set every device up on the same web address and keep using it: a different address, such as the preview site or the NAS's own IP, counts as a separate app
with its own pairing and saved entries. The address must be https, because offline use and the camera don't work without it.

Pair or sign in from the icon, not in the browser first. When questions or the schedule change, open the app once on Wi-Fi,
or use **Get event by scanning** on the tablet.

## 4. At the event

- **Scouts**: pick a name and a robot position (Red 1 to Blue 3), then scout each match.
- **Tablet**: open **Send** and show the code. Keep it still; it may change between two or more pictures.
- **Shifts**: a Lead makes them under Competition → Scouting → Shifts. Each scout then sees their own matches and robots in the scouting app.
- **Drive team**: open **Strategy** in the scouting app once with a connection. The match plans and picklist then work with no signal, and changes are sent later. To pass a plan to another device with no signal, use **Hand over by QR code** and scan it under **Collect**.
- **Collector phone** (signed in, with signal): open **Collect** and point the camera at the tablet. It uploads by itself.
- **Robot photos**: a team tablet shows a code that opens the photo page on a phone. That phone must be signed in to the portal in its browser.
- Hotspots stay off. Don't delete the icon or clear browser data while entries are waiting.
- To keep a tablet in the app: Guided Access on iPad, app pinning on Android.

### The pit screen

A big-type screen for the pit: our match, bumper color, queue times, the next matches and batteries.

1. In the portal, open **Competition → Pit screen**. On your own device, press **Use this device** and skip to step 3.
2. For a TV or shared device, press **Get a PIN** (needs the tablets permission). Open the link it shows on that device and type the PIN. Nobody signs in there.
3. Press **Full screen**. The screen stays on while the page is open.
4. Press **+ Add** under Batteries and add each battery by the number written on it.
5. For the event's live stream, open **Live stream** and paste the YouTube link of the video. Swipe or use the arrow keys to change pages.

With Nexus, the screen turns to the stream when our match goes on the field, and back when it's over. Press **Auto-switch** to turn that off, for example if the event is delayed and its times are behind. Each screen remembers its own choice. Estimated times never turn the page.

It needs a connection for live times and for saving batteries. Without one it keeps showing the last details it had.
`/pit?demo=1` shows made-up matches, with no sign-in. Nothing you change there is kept.

### Pit Crew

Robot problems, the before-match checklist, batteries, matches and repair history, for phones and tablets at `/pit-crew`.

1. Give the badge under **Competition → Admin → Pit Crew**, or in Member admin. Only students and mentors can have it. It adds the **Drive Team badge** column in **Competition → Admin → Permissions** to whatever the person's role has.
2. To let captains, sub-team leads or mentors in without the badge, tick **See Pit Crew** (view) or **Pit Crew entries** (view and edit) for their role, or for one person in the People tab.
3. On each phone, open `/pit-crew` with a connection, sign in, and add it to the Home Screen. After that it opens with no signal, and changes are sent later.
4. For a shared tablet, get a PIN on **Competition → Pit screen**, tick **Use it for Pit Crew too**, and type the PIN on `/pit-crew`. Photos need a phone that is signed in.
5. The checklist and the list of robot parts are edited under **Admin → Pit Crew**. The checklist starts over for each match.

Everyone else gets a small pit screen there, with **Report a robot problem**. A report waits until someone with **Approve reports** adds it to the list. The pit TV shows only how many problems are open.

Problems you can't fix at the event go to Tasks with **Put on Tasks**, and **Part used** takes a part out of Inventory.

## 5. Test on a real iPad and a real Android tablet first

Offline use only works on a deployed site (or `npm run build` then `npm start`), not with `npm run dev`. The camera needs HTTPS.

1. Set the tablet up as above, then turn on airplane mode.
2. Close the app fully, open it from the icon, and scout a match.
3. Restart the tablet, still in airplane mode. Open it again and check the entry is on **Send**.
4. Scan it with a phone, then check it in Competition → Scouting → Entries.
5. Leave the tablet a few days and open it again offline.
