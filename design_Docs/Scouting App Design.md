# FRC scouting app design

Dec 25, 2026 · @SirFelix

> Source of truth: the Claude Doc at https://claude.ai/artifact/BS1ZjfgZrK7YrkvfsUfQ3U (exported 2026-12-25). Mockup pictures are in scouting-mockups/, beside this file.

**Phase 1 (Collect) built Dec 25, 2026. Phases 2 (Combine) and 3 (Pick) built Dec 26, 2026**, on migrations `0075` to `0083`. See `SCOUTING-SETUP.md`. The app is now called Competition. Phase 4 and the 2027 season pack are still to come.

## Summary

The Scouting app is an offline-first web app inside the portal. Tablets with no SIM hand their data to a phone with signal by **showing a QR code that the phone scans**. A USB cable is the backup. Bluetooth and NFC are not worth building for this.

The app does four jobs at a competition:

- **Collect:** pit interviews and match scouting, on a laptop, phone or tablet, with no connection needed.
- **Combine:** match results, rankings and team stats from The Blue Alliance and Statbotics sit beside what our scouts saw.
- **Brief:** before each of our matches, one page on our partners and opponents.
- **Pick:** a ranked list for alliance selection, with each team’s strengths, autos and reliability.

Questions, scoring actions, point values and match timing live in a **season pack** that Leads edit in the app. A new game needs a new pack, not new code.

The 2027 game, BIOCORE, is released at [kickoff on January 9, 2027](https://www.firstinspires.org/programs/frc/game-and-season). Everything except the 2027 pack can be built and tested before then, using the 2026 game.

## Getting data off tablets with no SIM

QR codes are the best option because they use no radio, work on every device we might bring, and need no pairing.

*Diagram: A phone with signal carries the tablets’ data to the team database (How scouting data travels at an event)*

QR code · or USB\
Tablet, no SIM · Fills in the form offline · Keeps its own copy\
Collector phone · Scans every tablet · Uploads on cell data\
Scout’s own phone or a connected laptop · Same app and same form, saved on the device first · Uploads by itself whenever it has a connection\
The Blue Alliance and Statbotics · Schedule, scores, rankings, OPR and EPA · Pulled by a background job during events\
Team database · One record per scout, · robot and match · The same record arriving · twice is saved once · Scout counts are checked · against official scores\
Portal: match briefings, team pages and picklist · Each device keeps its last download, so these still open with no connection

### What the rules say

Rule E301 bans teams from setting up 802.11 (Wi-Fi) networks in the venue, and says a [hotspot from a phone counts as an access point](<https://www.frcmanual.com/2026/event-rules-(e)>). That link is an unofficial copy of the 2026 manual; FIRST’s own [2025 event rules](https://firstfrc.blob.core.windows.net/frc2025/Manual/Sections/2025GameManual-14EventRules.pdf) have the same rule. Neither text mentions Bluetooth. A phone or tablet using its own cell data is not an access point. The 2027 wording must be checked after kickoff.

### Options compared

| Option | Works on | Rules risk | Verdict |
| --- | --- | --- | --- |
| QR code, tablet screen to phone camera | Everything with a screen and a camera | None, no radio | **Main method** |
| USB cable, phone shares its cell data | Android phone to [Android tablet](https://support.google.com/googlepixeltablet/answer/13555750) or laptop; iPhone and iPad pairs need a test | Low, if the Wi-Fi hotspot stays off | **Backup**, and the way to send photos |
| Bluetooth internet sharing | [Android tablets](https://support.google.com/googlepixeltablet/answer/13555750), [iPads](https://microcenter.com/tech_center/article/5486/how-to-connect-an-ipad-to-an-android-via-bluetooth-tethering), [Windows laptops](https://support.microsoft.com/en-us/help/5032959) | Unclear, ask the FIRST Technical Advisor (FTA) first | Only if the FTA says yes |
| Bluetooth built into the app | Not iPhone or iPad: [Safari has no support](https://raw.githubusercontent.com/whatwg/bluetooth/main/implementation-status.md) | Unclear | No. A web page also can’t make a tablet and phone talk to each other directly |
| NFC tap | [Chrome on Android only](https://caniuse.com/webnfc) | None | No. Browsers can only read and write small tags, not pass data between devices |
| AirDrop or Quick Share | Same-brand devices, mostly | High, both can open a direct Wi-Fi link | No |

Other teams report the same. One found Bluetooth [“very sloppy” in the stands](https://www.chiefdelphi.com/t/scouting-connectivity/435774), and another calls QR [“the most hassle-free solution”](https://www.chiefdelphi.com/t/a-solution-to-uploading-scouting-data-with-bad-wi-fi/521988?page=2) for offline transfer.

### How the handoff works

1. The scout taps Submit. The entry is saved on the tablet and a QR code fills the screen.
2. The collector points their phone at it. The phone beeps, shows a check mark, and says which match and robot it got.
3. The scout taps “Scanned” and moves on. The tablet marks the entry as handed off but doesn’t delete it.
4. The phone uploads when it has signal. If the stands have none, it holds everything until someone walks it outside.
5. The scouting lead’s screen shows gaps, such as “Match 14, Red 2: nothing received”.

Every entry gets its own ID on the tablet, so scanning it twice never creates a duplicate.

![Mockup of the handoff: a tablet shows a QR code and the collector's phone confirms it](scouting-mockups/handoff.png)

### Will it fit?

Yes. A QR code holds [up to 2,953 bytes](https://www.qr-code-generator.com/blog/qr-code-data-capacity/), but dense ones scan badly, so the target is 800 bytes or less. As built, each code is kept small so cameras read it easily. One match entry with an auto path and a note took two codes that alternate on screen, and six entries took three.

For a backlog, the tablet plays a loop of codes like a short video and the phone collects them all. A 26-team event with 12 matches per team is 52 matches and 312 entries, or roughly 125 KB. Published browser tests reached [about 1 to 16 KB per second](https://www.dynamsoft.com/codepool/transfer-data-with-animated-qr-codes.html), so even a whole event would take somewhere between 10 seconds and 2 minutes.

The portal already makes QR codes (Attendance) and reads them with the camera (Inventory), so both halves have a starting point.

### Keeping data safe on the device

- Tablets load the app, schedule, assignments and forms over Wi-Fi the night before. An “Ready for offline” check shows green when everything is stored.
- On iPads the app must be added to the Home Screen. Safari can [delete a site’s saved data after seven days without use](https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), so nothing should sit on a tablet between events.
- A tablet warns before anyone clears it while it holds entries the server hasn’t confirmed.

### Opening the app with no connection

Each device needs one visit online to set up. After that the app opens from its Home Screen icon like any other app, with no connection.

1. On Wi-Fi, open the scouting link and add it to the Home Screen.
2. Open it from the new icon. Pair a team tablet with a Lead’s code, or sign in on a personal device.
3. Download the event and wait for the green “Ready for offline” check.
4. Turn on airplane mode, close the app, and open it again as a test.

| What someone does while offline | Can they get back in? |
| --- | --- |
| Closes the app, locks the screen or restarts the device | Yes, and a half-finished entry is still there |
| Their sign-in expires | Yes, scouting carries on and they sign in again when online |
| Tries to sign out | The app doesn’t allow it while offline or while entries are waiting |
| Opens the website in a browser instead of the icon | Maybe not. They should use the icon, which on an iPad keeps its own separate data |
| Deletes the icon, clears browser data or uses a private window | No, not until they’re online again, and entries not yet handed off could be lost |
| Never set the device up | No, they need a connection first or a spare tablet |

Team tablets can be locked to the scouting app for the day, so nobody leaves it by accident. iPads have [Guided Access](https://support.apple.com/en-us/ht202612), and Android has app pinning.

### Android and iOS apps later

Store apps come after the web version has worked at an event. The same code can be wrapped as an Android and iOS app, so the work carries over.

- **Gains:** a normal install, storage that clearing the browser can’t erase, and the option of Bluetooth later.
- **Costs:** Apple charges [$99 a year, waived for approved nonprofits](https://developer.apple.com/support/fee-waiver), and Google charges [$25 once](https://playcode.io/blog/how-much-does-it-cost-to-publish-an-app). Updates to app code can also wait on store review, which is a risk during an event.

## What people do in the app

### Pit scouting

A student picks a team from the event list and works through the interview. Teams not yet visited stay at the top.

- **Robot:** drivetrain, weight, size, what it can score and where, climb level, photos.
- **Autos:** each routine they claim to have, drawn on the field with its starting spot and expected points.
- **Strategy:** preferred role, defense experience, what they want from a partner.
- **Reliability:** what broke recently, spare parts, driver experience.

Pit answers are claims. Team pages show them beside what we saw in matches, for example “says level 3 climb, seen 2 of 7”.

### Match scouting

Six scouts each watch one robot, which is the setup [FIRST’s scouting guide](https://www.firstinspires.org/hubfs/web/program/frc/resources/intro-scouting.pdf?hsLang=en) suggests, plus one collector. The screen follows the match clock:

1. **Before:** the robot is already filled in from the assignment. The scout taps its starting spot, or “No show”.
2. **Auto:** the scout draws the path on the field with a finger and taps what was scored.
3. **Teleop:** large buttons for each scoring action, with undo. Games with fast scoring get +1, +5 and +10 buttons.
4. **Endgame:** climb attempted, level reached, time taken.
5. **After:** defense and driving ratings, broke down or tipped, and one short note.

Entry screens are built for one hand and use words with color, so red and blue are never told apart by color alone.

The mockups use the 2026 game, a simplified field, and made-up teams and numbers.

![Mockup of the auto screen: a scout draws the robot's path, with a Flip field button above](scouting-mockups/auto.png)

![Mockup of the teleop screen: large scoring buttons under a match clock](scouting-mockups/teleop.png)

### Super scouting

One experienced student or mentor per alliance writes about all three robots: defense, driver skill, how they work together. This stays separate so the six scouts can keep their eyes on counting.

### Scouting lead

The lead makes shifts from the match schedule, sees which entries are missing, and settles two entries for the same robot. Assignments rotate so nobody scouts all day, and they avoid times when a student is in the pit crew or on the drive team.

### Schedule and assignments

- **Every match is covered, not only ours.** Six scouts watch all six robots in each match, because any team could be our partner, opponent or pick.
- **The whole schedule is downloaded.** Once qualification matches are posted, each device stores the full list with everyone’s assignments. A scout can sit in the stands for many matches with no connection.
- **Changes travel by QR code.** A new schedule or shift list fits in a code or two, shown on the lead’s device. Playoff matches are added the same way after alliance selection.
- **Robots are assigned, and can be swapped.** Two scouts can trade, or someone can pick an open robot for a match.
- **Extra scouts double up** on our next partners and opponents, where a second count helps most.

### Two entries for one robot

| What happened | What the app does |
| --- | --- |
| The same entry arrives twice | Keeps one, because both carry the same ID |
| Two people scouted the same robot in the same match | Keeps both entries under that match, and averages their counts and ratings |
| Their counts are far apart | Flags it, and the lead can leave one out |
| Their notes or auto paths differ | Shows both |

However many people watched, a match counts once in a team’s averages.

### Facing the field from either side

A Flip field button turns the field around to match what the scout sees. Each device remembers its setting. Paths are always saved the same way up, so drawings made from opposite stands line up.

### Starting spot and driver station

The **starting spot** is where the robot sits on the field. The app shows the team’s usual spot as a faint guess, and the scout taps or drags the robot to where it really is. It can be moved at any time until the entry is submitted, and the start of the drawn path moves with it. After that, a correction replaces the entry.

The **driver station** (Red 1, 2 or 3, Blue 1, 2 or 3) is where the drive team stands. It comes from the match schedule, so scouts aren’t asked for it. It helps them find the right robot, and helps us plan who can see which side of the field. It doesn’t say where the robot starts, so the two are saved separately. If a team stands somewhere else, the scout can change it.

### People using their own device

A phone or tablet with a SIM runs the same app and uploads by itself, with no QR step. Its owner signs in to the portal. If signal drops, it saves everything and catches up later, and it can still show a QR code. Its hotspot must stay off.

### Practice mode

Scouts practice on recorded matches before the event. Their counts are compared with the official score, and nothing they enter touches real data.

## Season packs: changing the game without code

A season pack holds everything that changes each year. Leads edit it on a setup screen with a live preview, and can start from a copy of last year’s.

| Part | What a Lead sets | 2026 example |
| --- | --- | --- |
| Match timing | Each period’s name and length | [Auto 20 s, transition 10 s, four 25 s shifts, endgame 30 s](https://www.firstinspires.org/hubfs/web/volunteer/frc/2026-rebuilt-cheat-sheet.pdf?hsLang=en) |
| Scoring actions | Name, button style, points in each period | Fuel in the active hub, 1 point |
| Endgame | Levels and their points | Tower level 1, 2 or 3: 10, 20 or 30 points |
| Ranking points | Bonuses and their thresholds | Energized at 100 fuel |
| Field | Picture, starting spots, how red mirrors blue | REBUILT field |
| Pit questions | Any question, in sections | “Which tower level can you reach?” |
| Score matching | Which official score field checks which action | Fuel count against the official hub count |
| Picklist | Which stats count, and starting weights | Teleop fuel, climb, reliability |

Question types: number, counter, stopwatch, yes/no, pick one, pick several, rating, short text, photo, starting spot and drawn path.

### Changing questions mid-season

- Edits are made on a draft, then published as a new version. Every entry remembers the version it was made with, so old data stays readable.
- During an event, a Lead can add, reword or hide questions. Changing a question’s type makes a new question.
- A tablet with an older version still works, and its entries are accepted. It gets the new version over Wi-Fi or by scanning a QR code from the lead’s device.

## The Blue Alliance and Statbotics

Outside data covers what an alliance did. Our scouts cover what each robot did. The app takes the first from the internet so students only collect the second.

| We need | Source | Scouts needed? |
| --- | --- | --- |
| Team list, match schedule, results | [The Blue Alliance](https://github.com/TBA-API/tba-api-client-python) (TBA) | No |
| Rankings, alliances, awards, past events | TBA | No |
| Alliance score by category | TBA match details | No, and it checks our counts |
| OPR: a team’s estimated share of its alliances’ scores | TBA | No |
| EPA: expected points added, with an auto figure | [Statbotics](https://statbotics.readthedocs.io/en/latest/) | No |
| Points by one robot, misses, cycle time | Our scouts | Yes |
| Auto path and starting spot | Our scouts | Yes |
| Defense, driving, breakdowns | Our scouts | Yes |

OPR and EPA are estimates worked out from alliance scores. They are shaky early in an event, when each team has played only a few matches, so the app labels them as estimates and shows the match count.

### How it stays current

- A background job asks TBA for changes every few minutes, only on event days. TBA answers [“not modified”](https://blog.thebluealliance.com/2017/11/10/tech-talk-efficiently-querying-the-tba-api/) when nothing is new, which keeps requests small.
- TBA can also [message us](https://thebluealliance.com/apidocs/webhooks) when a score posts or a match is about 7 minutes away. That can trigger “your briefing is ready” alerts later.
- The job runs in Supabase rather than Vercel, so it doesn’t use the site’s limited Vercel CPU time. The TBA key stays on the server.
- If TBA is behind or down, scouting carries on and the app uses the backups below.

### When The Blue Alliance has no scores

Scouts never write down the total score. The app tries these in order:

1. **TBA.**
2. **[FIRST’s own event data service](https://frc-events.firstinspires.org/services/API),** which is free and includes match results.
3. **Typed in.** If neither has a score a few minutes after a match, the collector is asked for the red and blue totals from the screen. That is two numbers per match, by one person.

If an official score arrives later, it replaces the typed one, and the lead sees any difference.

Offseason events such as The Remix often need the third step. Organizers [choose whether to send results online](https://frc-events.firstinspires.org/OffSeasonEvent), and with FIRST’s basic offseason setup the scores stay in the building. When that happens, neither TBA nor FIRST has them.

The schedule has the same backups. A lead can also paste it from a spreadsheet, or scouts can type in each team number as they go. With typed totals, the app can check our counts for the whole match but can’t split the official score by category.

## Analytics

The match briefing comes first, because we use it before every match. The picklist is used once per event.

### Match briefing

One page for our next match, readable on a phone in the queue:

- Each partner’s and opponent’s average points, best role, climb rate and recent breakdowns.
- All autos drawn on one field, with a warning where a partner’s path crosses ours.
- Expected score for each alliance, with its likely range.
- The latest scout notes on each team.

### Match plan whiteboard

The briefing opens onto a whiteboard of the field for planning with our alliance partners.

![Mockup of the match plan whiteboard with six robots and two crossing auto paths](scouting-mockups/plan.png)

- **Starts filled in.** All six robots are placed where scouts saw them start, with their usual auto paths drawn. Paths that cross are circled.
- **Four boards per match:** auto, teleop, endgame and defense. Each has a pen, arrows, text, an eraser and robots to drag.
- **Play** moves the robots along their paths, so partners can see the timing.
- **Track what happened.** After the match, someone can mark what went to plan, and the board stays with that match.
- **Works offline.** A board is saved on the device that drew it. One person edits at a time, and a finished board can be handed to another device by QR code or shown as a picture.

### Team page

- Points per match by period, with the trend over the event.
- Average, best, and how much it varies. A steady 30 can be a better pick than a 45 that sometimes scores 5.
- Every auto we saw, laid over each other, with how often it worked.
- Pit claims beside match results, plus photos and notes.
- TBA and Statbotics figures, marked as outside data.

### Live dashboard

The dashboard updates as each match’s entries arrive, and suits a laptop or a screen in the pit. Four graphs are always at the top:

![Mockup of the live dashboard with four graphs and a closed Additional Metrics dropdown](scouting-mockups/dash.png)

- **Average points per match,** split into auto, teleop and climb, for the top teams.
- **Points over the event,** for one team against the event average.
- **Where the points come from,** by each period of the match.
- **How steady each team is,** from its lowest match to its highest.

Eight more sit below in an “Additional Metrics” dropdown. It opens in place, scrolls with the page, and closes from its top or bottom. Each device remembers whether it was left open.

| Graph | Question it answers | Extra work for scouts |
| --- | --- | --- |
| Defense | How much less does a robot score when this team defends it? | A tap for who is being defended, and a tap for each foul |
| Climb success | Which level does each team reach, and how often does it fail? | None |
| Reliability grid | Who broke down, tipped or didn’t show, match by match? | None |
| Auto success | How often does each team’s auto work, and for how many points? | None |
| Accuracy | How much of what they shoot goes in? | None |
| Time use | How long do they spend scoring, collecting, passing and defending? | None |
| Hidden gems | Who scores more than their event rank suggests? | None |
| Bonus ranking points | Which teams help earn each bonus? | None |

![Mockup of the Additional Metrics dropdown opened to show eight graphs of made-up data](scouting-mockups/dash-more.png)

Any graph can switch to another team or to recent matches only. The graphs follow the season pack, so a new game’s scoring actions appear without new code.

### Measuring defense

Strong defenders can carry an alliance while scoring little, so points alone would rank them too low. The app measures them on their own terms:

- **Points held back:** the defended robot’s usual points, minus what it scored in the match where this team defended it.
- **Cost in fouls:** points given away while defending.
- **Time spent defending,** and the scouts’ defense rating.

These appear on the team page and feed the Defense slider on the picklist. The match plan also marks which opponent is most worth defending. Every figure shows how many matches it’s based on, because a robot can have a bad match for other reasons. One or two matches are marked as early.

### Checking our own counts

For each match, the app adds up our three scouts’ counts for an alliance and compares the total with the official one. A large gap flags the match for review.

In a fast-scoring game nobody counts perfectly. The app can use our counts only as each robot’s share, and take the total from the official score:

```latex
\text{robot points} = \text{official alliance points} \times \frac{\text{our count for this robot}}{\text{our count for all three robots}}
```

We show gaps to the scouting lead only, as a reason to coach or swap a scout, never as a public ranking of students.

### Picklist

1. Sliders set how much each stat matters, and teams sort by the result.
2. The group drags teams into a final order, and marks any “do not pick” with a reason.
3. A side-by-side view helps settle close calls. FIRST’s guide suggests comparing teams in pairs and [ranking at least 24](https://www.firstinspires.org/hubfs/web/program/frc/resources/intro-scouting.pdf?hsLang=en).
4. During selection, tapping a team marks it taken and the next best choice moves up. This works offline on the drive team’s device.

![Mockup of the picklist: weight sliders beside a ranked list of teams](scouting-mockups/pick.png)

A “Why pick us” card does the reverse. It puts our own best numbers and auto on one page to show teams that may choose us.

## How it fits the portal

- **Two entrances, one app.** The Scouting tile at /portal/scouting holds setup, team pages and the picklist. A separate page at /scout holds the entry forms and works with no connection, much as the Attendance kiosk has its own page.
- **Team tablets aren’t signed in as a person.** A Lead pairs each tablet once with a code, like a kiosk, and scouts pick their name. Phones use the member’s own sign-in, and an expired sign-in never blocks saving an entry.
- **Uploads go straight from the device to Supabase,** which keeps Vercel usage near zero at events.
- **Linked apps:** the competition in Team Events supplies the crew list for shifts. Practice mode can be a Training module.

### Data stored

| Table | Holds |
| --- | --- |
| sct\_packs | Season packs and every published version |
| sct\_events, sct\_teams, sct\_matches | Event, team list, schedule and official results |
| sct\_assignments | Who watches which robot, by match |
| sct\_devices | Paired tablets, last seen, entries still waiting |
| sct\_entries | Pit, match and super-scout entries, with scout, device, pack version, and who carried it |
| sct\_photos | Robot photos, shrunk on the device |
| sct\_stats | Latest TBA and Statbotics figures |
| sct\_picklists | Weights, final order, taken and do-not-pick marks |

Entries are never overwritten. A correction is a new entry that replaces the old one, and the old one stays visible to leads. That way two offline devices can’t erase each other’s work.

**Robot photos** are too large for QR codes. The easiest way is a phone with signal: the tablet shows a small code, the scout scans it with a phone, and the camera opens for that team. As built, a team tablet always sends the scout to a phone this way, and a photo taken on a phone with no signal waits there until it has some. The written answers don’t wait for it.

### Who can do what

| Permission | Student | Sub-Team Lead | Team Captain | Mentor | Lead |
| --- | --- | --- | --- | --- | --- |
| Scout and carry data | Yes | Yes | Yes | Yes | Yes |
| See team pages and briefings | Yes | Yes | Yes | Yes | Yes |
| Set shifts, fix entries | No | No | Yes | Yes | Yes |
| See and edit the picklist | No | No | Yes | Yes | Yes |
| Pair tablets, edit season packs | No | No | No | No | Yes |

Leads can change these defaults or grant one person more, as in Tasks and Team Events. A student scouting lead would get the shifts and picklist permissions this way.

Parents with a portal account can scout and carry data by default, but don’t see team pages, notes or the picklist unless a Lead turns that on.

## Our 2027 events and devices

The first event starts eight weeks after kickoff, and the second starts three days after the first ends.

| Event | Dates | Venue | Teams listed |
| --- | --- | --- | --- |
| [Space City @ Friendswood #1](https://frc-events.firstinspires.org/2027/TXSPA) | March 6 to 8, 2027 | Clearbrook High School, Friendswood | 26 |
| [Houston](https://frc-events.firstinspires.org/2027/TXHOU) | March 11 to 13, 2027 | M. O. Campbell Center, Aldine Bender Road | 25 |

Only March 9 and 10 fall between them, so that gap is for charging, clearing tablets and small question changes, not new features.

Up to six students scout at once, one per robot. We may have up to 15 tablets, a mix of Android and iPad. A suggested split:

| Use | Tablets |
| --- | --- |
| Match scouting | 6 |
| Charged spares for the stands | 4 |
| Pit scouting | 3 |
| Super scouting and scouting lead | 2 |

The collector should be a seventh person, such as a mentor or the scouting lead, using a phone with signal. They can scan every few matches, because each tablet holds its entries and plays them back as one loop of codes. Android and iPad tablets show the same codes, so a mix makes no difference to the QR handoff.

## What to borrow from existing apps

Build our own inside the portal and borrow the best ideas. Adopting a whole app would mean a second set of accounts, a second database, and no link to our roster and events.

| App | Idea to take | Why not use it as is |
| --- | --- | --- |
| [SPOT](https://www.team3061.org/spot) (team 3061) | Buttons set by config files, a lead screen that checks incoming data, TBA scores | Separate app to host; its [code is Apache 2.0](https://gh.r-mj.com/HuskieRobotics/SPOT), so we may reuse parts with credit |
| [ScoutingPASS](https://www.chiefdelphi.com/t/frc-scouting-apps-and-resources/424829) (PWNAGE) | QR from phone to laptop, no internet needed | Ends in an Excel sheet, no analytics |
| [QRScout](https://gh.r-mj.com/LynkRobotics/QRScout) | A clean list of question types, and fields that reset or count up after each match | Entry form only |
| [FRC Krawler](https://www.team2052.com/frckrawler/) (team 2052) | Set up metrics once on a main device, then send them to the rest | Android app that syncs by Bluetooth |
| Lovat | [Weight sliders, then a hand-sorted picklist](https://apps.apple.com/app/lovat-dashboard/id6467466592); [assigned matches and a training mode](https://apps.apple.com/us/app/-/id6467335014) | Its season’s questions aren’t ours to edit |
| [Viper](https://viperscout.com/) (team 1073) | Match-planning whiteboard and alliance selection tool | Separate app to host |
| [robototes ScoutingApp](https://github.com/robototes/ScoutingApp) | Drag-and-drop form editor | Android tablets only |

Viper’s [project page](https://github.com/FRCTeam1073-TheForceTeam/viper) lists offline match scouting, a match planner with a field whiteboard, a match predictor and a free MIT license. The robototes row comes from a search summary, because its page couldn’t be read for this draft.

## Build plan

| Phase | What ships | Done when |
| --- | --- | --- |
| 1. Collect | Season packs, pit and match forms, offline saving, tablet pairing, QR handoff | Six tablets, both Android and iPad, in airplane mode scout a recorded 2026 match and all six entries reach the portal |
| 2. Combine | TBA and Statbotics, shifts, missing-entry screen, count checks, team pages, match briefing and whiteboard, live dashboard, backup scores | A past 2026 event loads and its briefings look right to the drive team |
| 3. Pick | Picklist, live selection mode, auto overlays, “Why pick us” card | The team runs a mock selection offline |
| 4. Later | Android and iOS apps, match alerts, year-over-year history | After the season |

The 2027 pack is written once the game is out on January 9. Phases 1 and 2 are the minimum for our first event, and a full practice day should come before it.

## Risks

- **Not ready in time.** If phase 1 hasn’t passed its test by February 20, 2027, two weeks before our first event, we take ScoutingPASS or SPOT to that event instead.
- **Rules change.** The 2027 manual may reword E301. QR is safe under any wireless rule, which is another reason to lead with it.
- **QR scanning in the stands.** Glare, cracked screens and old cameras slow it down. Phase 1 tests our real tablets outdoors and under gym lights.
- **Too few scouts.** With fewer than six, the lead can assign only our upcoming partners and opponents instead of every robot.
- **Tired scouts, bad counts.** Shifts, short forms and the check against official scores limit the damage.
- **Dead batteries.** The rules promise an outlet in the pit, not in the stands. Bring power banks.

## Open questions

Each has a default the build will follow unless changed.

- [ ] Who is the collector, and does their phone get signal at both venues? *Default: a mentor, uploading outside if the stands have none.*
- [ ] Which iPad and Android models do we have? *Default: test the oldest of each first.*
- [ ] Can all students see the picklist? *Default: no, only people with the permission.*
- [ ] Will we share data with other teams? *Default: no, but anyone with picklist access can export a spreadsheet.*
