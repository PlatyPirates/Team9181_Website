# Scouting setup

Scouting replaces the "Coming soon" placeholder at `/portal/scouting` and adds the offline scouting app at `/scout`.
Design doc: `design_Docs/Scouting App Design.md`. This is phase 1 (Collect): pit and match forms, offline saving, QR handoff.
The Blue Alliance, shifts, dashboard and whiteboard are phase 2. The picklist is phase 3.

## 1. Database

Run `supabase/migrations/0075_scouting.sql` in the Supabase SQL editor (after 0074). It is safe to run twice.
**Run it before the new code goes live**: until then the Scouting pages only show an error.

It adds the `sct_*` tables and functions and a private `scouting` storage bucket for robot photos.
It also updates the shared `file_can` function, so if you ever run 0044 or 0066 again, run 0075 again after it.

Then run `supabase/migrations/0076_scouting_icon.sql` (the App icon setting), also safe to run twice. If you ever run 0075 again, run 0076 again after it.

There are no new packages, environment variables or scheduled jobs.

## 2. Before an event (a Lead, in the portal)

1. **Season packs**: make one from the 2026 game, change the questions, then publish it. Make the 2027 pack after kickoff.
2. **Events**: add the event, choose its pack, and make it the current event. Paste the team list, and the match schedule when it's out.
3. **Tablets**: add each team tablet to get its 6-digit code.
4. **App icon** (at the bottom of Tablets): pick the Home Screen picture before setting devices up. On devices that already have the app, Android can take a day or more to change it, and an iPad or iPhone needs the app removed and added again. Send every entry first.
5. **Permissions**: check who can scout, see data and set things up. Parents can scout but can't see the data by default.

## 3. Each device, once, on Wi-Fi

1. Open `/scout` on the live website. iPad and iPhone: use Safari. Android: use Chrome.
2. Add it to the Home Screen, then open it **from the icon**. An iPad keeps separate data for the icon and for Safari.
3. Team tablet: type its 6-digit code. Own phone or laptop: sign in to the portal.
4. On **Device**, wait for "✓ Ready for offline".

Pair or sign in from the icon, not in the browser first. When questions or the schedule change, open the app once on Wi-Fi,
or use **Get event by scanning** on the tablet.

## 4. At the event

- **Scouts**: pick a name and a robot position (Red 1 to Blue 3), then scout each match.
- **Tablet**: open **Send** and show the code. Keep it still; it may change between two or more pictures.
- **Collector phone** (signed in, with signal): open **Collect** and point the camera at the tablet. It uploads by itself.
- **Robot photos**: a team tablet shows a code that opens the photo page on a phone. That phone must be signed in to the portal in its browser.
- Hotspots stay off. Don't delete the icon or clear browser data while entries are waiting.
- To keep a tablet in the app: Guided Access on iPad, app pinning on Android.

## 5. Test on a real iPad and a real Android tablet first

Offline use only works on a deployed site (or `npm run build` then `npm start`), not with `npm run dev`. The camera needs HTTPS.

1. Set the tablet up as above, then turn on airplane mode.
2. Close the app fully, open it from the icon, and scout a match.
3. Restart the tablet, still in airplane mode. Open it again and check the entry is on **Send**.
4. Scan it with a phone, then check it in Scouting → Data.
5. Leave the tablet a few days and open it again offline.
