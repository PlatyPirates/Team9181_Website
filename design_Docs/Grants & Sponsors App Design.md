Portal app · Design proposal · Draft for review

# Grants & Sponsors

A home for every sponsor and grant the Platy Pirates chase: who is working on it, what's due, what we sent, what came back, and what next year's team should know before they start.

Requested by **SirFelix** Date **Nov 29, 2026** Route **/portal/sponsors** Next migration **0011_funding.sql** Status **Design only, no code yet**

[Overview](#overview) [Landing page](#landing) [List views](#lists) [Flow page](#flow) [Capture fields](#capture) [Submission history](#history) [Permissions](#permissions) [Data model](#data) [Routes & rollout](#build) [Open questions](#questions)

1 · Overview

## What the app does

The app tracks two kinds of record. A **funder** is an organization we have a relationship with: a company, a foundation, a credit union, a school district. It persists across years. An **opportunity** is one ask to that funder in one season: a grant application, a sponsorship request, an in-kind donation. Each opportunity moves through a status pipeline, has people assigned with a progress bar, carries its own dates, files and pasted write-ups, and ends with a decision and a short retrospective.

Recurring opportunities roll over. When a recurring grant closes, one click creates next season's opportunity, linked to this one, with the answers, contacts and "tips for next year" carried forward. Over a few seasons each funder page becomes a full history of every ask, every submission and every result.

**Design principles**

- Mentors see it by default. Everyone else gets access through a permissions grid by role, with per-person overrides and a "request access" button.
- Everything a future student needs to reapply lives on the record: the prompts we answered, what we submitted, what the reviewer said, what we would change.
- Submissions are frozen. Once a submittal is recorded, its files and answers can't be edited, so the history stays true.
- Same look as the rest of the portal: theme tokens, works in parchment, heritage and dark.

#### Vocabulary used below

- **Season**: the FRC year, e.g. "2026–27", running Aug 1 to Jul 31 (setting).
- **Kind**: Grant, Sponsorship, In-kind, or Matching gift.
- **Status group**: the five collapsible blocks (Pipeline, In progress, Waiting to hear, Won, Closed).
- **Obligation**: something we owe after an award (thank-you, logo on robot, final report). These make up the thank-you queue.

#### Status pipeline

| Group | Statuses |
| --- | --- |
| Pipeline | Prospect · Suggested · Planning |
| In progress | Drafting · Internal review |
| Waiting to hear | Submitted · Waitlisted |
| Won | Awarded · Reporting due |
| Closed | Completed · Declined · Not pursued · Withdrawn |

Statuses live in a table, so Leads can rename or add them (same idea as calendar categories). Groups are fixed.

2 · Landing page

## Who our sponsors are, at a glance

The first screen anyone sees on opening the app. It answers "who is sponsoring us this season, what grants did we get, and what's due soon" without any clicking. Dollar figures only appear for people who hold the `view_amounts` permission; everyone else sees the same page without numbers.

team9181.org/portal/sponsors

Sample names and amounts

GRN · Grants & Sponsors

### 2026–27 season

[All opportunities](#lists)

Received this season$18,4507 awards · 3 grants, 4 sponsors

Active sponsors92 new this season

Waiting to hear$11,0004 submitted

Due in 14 days3next: Dec 4

#### Season goal: $30,000

62% received

Received $18,450Pending decisions $11,000Goal set by Leads in settings

#### Our sponsors this season

[Grouped by tier](#lists)

#### Flagship

$5k–9,999

R

Riverbend Energy$6,000 · since 2024

ThankedLogo on robot

#### Captain

$2k–4,999

I

Ironclad Fabrication$2,500 + CNC time

ThankedWebsite

L

Lakeshore Credit Union$2,000 · new

Thank-you due Dec 6

#### First Mate & Crew

$100–1,999

N

Northside Rotary$1,000

B

Bayou Print Co.In-kind · shirts

+4

4 more Crew sponsorsShow all

#### Grants received

[This season](#lists)

| Grant | Amount | Report |
| --- | --- | --- |
| Delta STEM Fund Robotics Access Grant | $3,000 | Jun 15 |
| State Workforce Board Youth Tech Mini-Grant | $2,500 | None |
| FIRST Rookie-to-Veteran Registration help | $1,450 | None |

#### Coming up

[Next 30 days](#lists)

- Dec 4Harbor Foundation · application dueMKJT
- Dec 6Thank-you to Lakeshore CUAL
- Dec 12Ironclad · renewal letter draftRP

The tier groups reuse the public site's tiers from `lib/sponsor-tiers.ts` (Admiral, Flagship, Captain, First Mate, Crew), so a sponsor lands in the same tier here as on the website. The small tags under each sponsor come from that award's obligations and form the thank-you queue.

3 · List views

## Blocks or Explorer, one toggle

Both views show the same opportunities with the same filters. The toggle, the filters and the sort live in the page address (`?view=table&sort=due`), so a filtered list can be bookmarked or sent to someone. Each person's last view and collapsed groups are remembered. Try the toggle, the group headers and the column headers below.

team9181.org/portal/sponsors/items?view=blocks

Only mine

›

#### In progress

3$9,500 asked

H

**Harbor Foundation: Community STEM Grant**Harbor Foundation

GrantDraftingDec 4 · 5d

60%MKJT

$5,000

I

**Ironclad Fabrication: 2027 renewal**Ironclad Fabrication · ↻ yearly

SponsorDraftingDec 12 · 13d

25%RP

$2,500

S

**Southern Grid Co.: Tool sponsorship**Southern Grid Co.

SponsorInternal reviewJan 9 · 41d

85%ALDV

$2,000

›

#### Waiting to hear

2$11,000 asked

G

**Gulf Coast Fund: Equipment grant**Gulf Coast Community Fund · ↻ yearly

GrantSubmittedDecision \~Jan 15

100%MK

$8,000

P

**Pelican Bank: Youth sponsorship**Pelican Bank

SponsorSubmittedFollow up Dec 15

100%JT

$3,000

›

#### Pipeline

62 suggested by students

?

**Collapsed groups load their rows when opened**Six prospects in this group

›

#### Won

7$18,450 received · 3 obligations open

✓

**Awarded this season**Riverbend, Delta STEM, Lakeshore CU and 4 more

›

#### Closed

42 declined · 2 not pursued

–

**Closed this season**Retros written for 3 of 4

AllMineDue in 30 daysRecurring, not startedNeeds a retro+ Save view

|  | ▼ |  |  |  |  |  |  |  |  |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Harbor Foundation** · Community STEM | Grant | Drafting | Dec 4 | $5,000 | – | 60% | MKJT | One-time | 2026–27 |
| **Ironclad Fabrication** · 2027 renewal | Sponsor | Drafting | Dec 12 | $2,500 | – | 25% | RP | ↻ Yearly | 2026–27 |
| **Pelican Bank** · Youth sponsorship | Sponsor | Submitted | Dec 15 | $3,000 | – | 100% | JT | One-time | 2026–27 |
| **Southern Grid Co.** · Tool sponsorship | Sponsor | Internal review | Jan 9 | $2,000 | – | 85% | ALDV | One-time | 2026–27 |
| **Gulf Coast Community Fund** · Equipment | Grant | Submitted | Jan 15 | $8,000 | – | 100% | MK | ↻ Yearly | 2026–27 |
| **Delta STEM Fund** · Robotics Access | Grant | Reporting due | Jun 15 | $3,000 | $3,000 | 100% | AL | ↻ Yearly | 2026–27 |
| **Riverbend Energy** · Flagship sponsor | Sponsor | Awarded | Feb 1 | $6,000 | $6,000 | 100% | DV | ↻ Yearly | 2026–27 |

**Filter: Kind** [x] Grant [x] Sponsorship [ ] In-kind [ ] Matching gift

**Column filters by type.** Text columns get "contains". Choice columns (Kind, Status, Season, Recurs, Assigned) get checkboxes like the one shown. Dates get a range plus quick picks (overdue, next 7 / 30 days). Money and Progress get min and max.

**Columns menu** adds hidden columns: Funder type, Priority, Categories, Opens, Decision date, Funds received, Owner, Last activity, Retro written.

**Saved views** are per person. Leads can mark a saved view as shared so it shows for everyone.

4 · Flow page

## One page per opportunity

Clicking any row opens the opportunity. The stepper across the top shows where it is in the flow and is also how status changes: clicking the next step moves it forward (with a prompt for anything that step needs, such as a submission record). The tabs hold the work. The sidebar keeps the key facts in view.

team9181.org/portal/sponsors/items/harbor-foundation-2026-27

H

Grant · 2026–27 · Harbor Foundation

### Community STEM Grant

DraftingApplication due Dec 4, 5:00 PM CT · 5 daysApplied before: 2025–26 (declined)

Step 1Research

Step 2Plan

Step 3Draft

Step 4Review

Step 5Submit

Step 6Decision

Step 7Follow-up

Step 8Retro

**Tip from last year's team (2025–26 retro)**They told us our budget was vague. List each purchase with a price and a link, and include a photo of students using the tools.

#### Checklist · 3 of 5 done

[Edit steps](#capture)

- ✓Confirm eligibility (501(c)(3) via school district)MK
- ✓Get budget numbers from FinanceDV
- ✓Collect 3 outreach photosJT
- Answer the 4 application questionsMK · Dec 2
- Mentor reviewAL · Dec 3

Q2. Describe how this funding will serve students in your community.Draft

Limit: 250 words·Reused from Gulf Coast 2026 (edited)·Last edit MK, 2h ago

212 / 250 words

Drop files here or browse · PDF, Word, Excel, images up to 25 MB\
Choose a tag on upload: Draft, Supporting, Submitted, Award letter, Report, Receipt, Photo

- DOCX**Harbor narrative v3.docx**Draft · v3 of 3 · MK · Nov 28Versions
- XLSX**Tool budget 2026-27.xlsx**Supporting · DV · Nov 24Open
- PDF**District 501c3 letter.pdf**Supporting · from funder library · reused 4 timesOpen

Nothing submitted for this season yet. See [Submission history](#history) for how this tab looks after a submittal.

The structured fields: basics, eligibility, amounts, dates, restrictions. Mocked field by field in [Capture fields](#capture).

Decision, award amount, funds received, and obligations (thank-you, logo, report). Unlocks at the Decision step. See [Capture fields F and G](#capture).

The look-back form. Appears at the Decision step and nags the owner until it's filled. See [Capture field H](#capture).

- Nov 28, 9:14 PM**MK** uploaded Harbor narrative v3.docx
- Nov 27, 7:02 PM**AL** commented: "Q3 needs a number for students reached."
- Nov 20, 6:40 PM**DV** moved it from Planning to Drafting

#### Key facts

Asking$5,000

Range offered$1k–$7.5k

OpensOct 15

DueDec 4, 5 PM

Decision\~Feb 1

RecurringNo

Apply at[harborfdn.org/apply](#flow)

Loginteam@ account

#### Team

[Assign](#flow)

60%

- MKMaya K. · Owner, writer2/3
- JTJordan T. · Photos1/1
- ALMentor A. L. · Reviewer0/1

#### Funder

Harbor Foundation · Private foundation. Relationship owner: D. V. [Open funder page](#data) for contacts and every past ask.

### How progress is calculated

The progress bar is the share of checklist steps done. Each kind starts from a checklist template that Leads edit (for example, Grant: eligibility, budget, photos, answers, review, submit). Steps can be added or removed per opportunity, and each step can be assigned to a person, which is where the per-person "2/3" in the Team box comes from.

The owner can override the bar with a slider when the checklist doesn't fit. An override shows a small "set by hand" marker so nobody mistakes it for computed progress.

### Dates feed the Team Calendar

Each date row on an opportunity has an "On team calendar" switch. When it's on, the app creates a calendar event (category "Grants", visible to the people who can see this opportunity) and keeps it in sync. Reminders then come from the calendar's existing email and Google push, so this app doesn't need its own reminder system in v1.

5 · Capture fields

## What we record, and who sees it

Eight input areas, A to H. Each has a mockup of the form, then the field-by-field spec. "Who sees" and "Who edits" use the permission names from [section 7](#permissions). "Editors" means anyone assigned to the opportunity plus anyone with `edit_any`. Fields with a lock tag are hidden from people who lack that permission.

A · Funder profile

### The organization, kept across years

Lives on the funder page, shared by every opportunity with that funder. Edited by `manage_funders` and the relationship owner.

Organization name *

Funder type *

Website

Relationship ownerThe mentor or Lead who keeps in touch year to year.

What they care aboutTheir giving focus, in plain words. Next year's writers read this first.

How we're connected

Restrictions

Contacts view_contacts

NameTitleEmailPhonePrimary

Pat MorenoProgram officerpat@harborfdn.org555-0142●

\+ Add contact

Website listing

Show on public Sponsors pageLogo uploaded

v1.2: drives the public Sponsors page instead of the hand-edited list. See Q4.

Field spec · A · Funder profile

| Field | Type | Hint shown | Who sees | Who edits |
| --- | --- | --- | --- | --- |
| Organization name | text, required, unique | – | view | manage_funders |
| Funder type | select | – | view | manage_funders |
| Website | url | – | view | manage_funders |
| Logo | image upload | Square or wide, transparent PNG or SVG works best | view | manage_funders |
| Relationship owner | member picker | The person who keeps in touch year to year | view | manage_funders |
| What they care about | textarea | Their giving focus, in plain words | view | manage_funders, owner |
| How we're connected | text | Who introduced us, any family link | view | manage_funders, owner |
| Restrictions | text | Geography, what they won't fund | view | manage_funders, owner |
| Contacts (repeating) | name, title, email, phone, preferred channel, notes, primary | – | view_contacts | manage_funders, owner |
| Matching gift program | toggle + notes | Do employees get donations or volunteer hours matched? | view | manage_funders |
| Website listing | toggle + tier + display name | – | view | manage_funders |
| Private notes | textarea | Things not for students, e.g. sensitive history | view_confidential | manage_funders |

B · Opportunity basics

### This season's ask

The About tab. Editors change it. Created through "+ New" or by rolling over last season's record.

Funder *

Title *The funder's own name for the program.

Kind *

GrantSponsorshipIn-kindMatching gift

Season

Where to apply

Which account we useNever type a password here. Say who holds it.

Recurring

Comes back every seasonUsually opensdue

Recurring records show up in "Recurring, not started" a month before they usually open.

Amount offered view_amounts

to

We're asking for view_amounts

What it pays forTags: Registration, Travel, Parts, Tools, Outreach, Team gear, General.

Priority

Eligibility notes

Who can see this opportunity

ConfidentialOn: only people assigned and people with view_confidential can open it. Use for sensitive donors.

Field spec · B · Opportunity basics

| Field | Type | Hint shown | Who sees | Who edits |
| --- | --- | --- | --- | --- |
| Funder | funder picker, required | – | view | Editors |
| Title | text, required | The funder's own name for the program | view | Editors |
| Kind | grant · sponsorship · in_kind · matching | – | view | Editors |
| Season | select (from settings) | – | view | Editors |
| Status | status key (stepper) | – | view | Editors; Won/Closed need record_decision |
| Where to apply | url | – | view | Editors |
| Which account we use | text | Never type a password here | Editors | Editors |
| Recurring + cadence + usual months | toggle, select, 2 × month | – | view | Editors |
| Amount offered (min, max) | money | – | view_amounts | Editors |
| Asking for | money | – | view_amounts | Editors |
| What it pays for | tags (text\[\]) | Pick all that apply | view | Editors |
| Priority | high · medium · low | – | view | Editors |
| Eligibility notes | textarea | How we qualify, fiscal sponsor, rules | view | Editors |
| Confidential | toggle | Only assigned people and view_confidential | view | edit_any |

C · Dates

### Every deadline, one list

Seen by view. Edited by Editors.

WhatWhenCalDone

OpensOct 15–✓

Internal draft dueDec 2●

**Application due**Dec 4 · 5 PM CT●

Decision expected\~Feb 1–

\+ Add date · LOI due, Report due, Thank-you due, Site visit, Custom

The row marked bold is the "Next due" shown in the lists: the earliest date that isn't done. "\~" means approximate, set with an "about" checkbox.

D · Team & progress

### Who's on it

Seen by view. Assigning needs assign (or being the owner).

PersonRoleSteps

Maya K.Owner · Writer2/3

Jordan T.Photos & data1/1

A. L. (Mentor)Reviewer0/1

\+ Assign · roles: Owner, Writer, Reviewer, Photos & data, Submitter

Progress override

Set by handOff: computed from the checklist (60%).

E · Application content

### Questions, answers and pasted write-ups

The Work tab. Seen by view. Edited by Editors. For forms where we typed answers straight into a website, this is where those answers are kept.

Question, copied from the form

Length limit

Stage

Answer368 / 1,500 charactersPaste exactly what was (or will be) submitted. Formatting is kept as plain text with line breaks.

Reuse

Add to the answer bank when final

The answer bank is a searchable list of every final answer from every year, tagged by topic (team history, outreach, budget, impact, diversity).

Questions are ordered and can be dragged. A whole-form "paste" mode accepts a block of text with Q/A pairs and splits it into rows.

Field spec · C, D, E

| Field | Type | Hint shown | Who sees | Who edits |
| --- | --- | --- | --- | --- |
| Date: what | opens · loi_due · draft_due · app_due · decision · funds · report_due · thanks_due · site_visit · custom | – | view | Editors |
| Date: when | date + optional time (CT), "about" flag | – | view | Editors |
| On team calendar | toggle → calendar_events row | Adds it to the Team Calendar with reminders | view | Editors |
| Done | checkbox (who + when stored) | – | view | Editors |
| Assignee + role | member picker + role select | – | view | assign, owner |
| Checklist step | text, assignee, due date, done | – | view | Editors (assignee can tick own) |
| Progress override | toggle + 0–100 slider | Off: computed from the checklist | view | owner, edit_any |
| Question | text | Copy it exactly from the form | view | Editors |
| Length limit | number + chars/words/none | – | view | Editors |
| Answer | long text with live counter | Paste exactly what was submitted | view | Editors |
| Stage | draft · review · final | – | view | Editors |
| Answer bank + topic tags | toggle + tags | Lets future teams search and reuse it | view | Editors |

F · Record a submission

### What we actually sent

Opens from "Record submission" or the Submit step. Anyone assigned can record one. Saved submissions are locked; a correction is added as a note, never an edit.

Submitted on *

Submitted by

How

Confirmation number or referenceFrom the confirmation email or page.

Amount requested view_amounts

Round

Files sent

[x] Harbor narrative v3.docx[x] Tool budget 2026-27.xlsx[x] District 501c3 letter.pdf

Ticked files are copied into this submission and tagged Submitted. Drafts stay where they are.

Answers sent

Snapshot all 4 answers from the Work tab

Saves a frozen copy of each question and answer exactly as it stands now.

Notes

G · Decision, award and what we owe

### After they answer

The After award tab. Recording a decision needs record_decision (Leads, Finance and Business mentors by default).

Decision

AwardedPartlyDeclinedWaitlistedWithdrawn

Decision date

Amount awarded view_amounts

In-kind value and description

Funds received on

Paid to view_amounts

Grant period

to

Award letter

Spending rulesCopied into the Finances app later so purchases can be checked against it.

What the reviewers said

What we owe them (thank-you queue)

ObligationDueOwnerDone · proof

Thank-you letter signed by studentsFeb 14JT–

Social post tagging @harborfdnFeb 20Media–

Final report with photosJan 31, 2028MK–

\+ Add · Thank-you, Logo on robot, Logo on shirt, Website listing, Social post, Site visit / demo, Report, Custom

H · Retro

### Notes for next year's team

The Retro tab. Unlocks at Decision. The owner writes it; any Editor can add to it; everyone with view can read it. "Tips for next year" is pinned to the top of the rolled-over record.

What went well

What we'd do differently

Roughly how many hours did it take?All people together. A guess is fine.

Was it worth the effort?

*1**2**3**4**5*

1 = not worth it, 5 = do this every year.

Apply again next season?

YesMaybeNo

How's the relationship?

Tips for next year *Shown at the top of next season's record. Write it for a student who has never seen this grant.

Roll over copies funder, title, kind, recurring settings, questions (answers marked "from last year"), checklist and tips.

Field spec · F, G, H

| Field | Type | Hint shown | Who sees | Who edits |
| --- | --- | --- | --- | --- |
| Submitted on / by / how | datetime, member, select | – | view | Editors (create only) |
| Confirmation reference | text | From the confirmation email or page | view | Editors (create only) |
| Round | loi · full · revision · report | – | view | Editors (create only) |
| Amount requested | money | – | view_amounts | Editors (create only) |
| Files sent / answers snapshot | file links, jsonb snapshot | Frozen copy | view | nobody after save |
| Submission notes | append-only notes | – | view | Editors (add only) |
| Decision + date | select, date | – | view | record_decision |
| Amount awarded, paid to | money, select | – | view_amounts | record_decision |
| In-kind value + description | money + text | – | view (value: view_amounts) | record_decision |
| Funds received, grant period | date, date range | – | view | record_decision |
| Spending rules | textarea | Copied to Finances later | view | record_decision |
| Reviewer feedback | textarea | – | view | Editors |
| Obligation rows | type, due, owner, done, proof file/link | – | view | Editors; owner ticks own |
| Retro fields | textareas, number, 1–5, yes/maybe/no, select | Write it for a student who's never seen this grant | view | Editors |

6 · Submission history

## Every submittal, every year

History shows up in two places. The Submissions tab lists every submittal on this record (an LOI, then the full application, then the final report). The funder page shows the chain of seasons: each rolled-over record links to the one before it, so you can step back through 2024, 2025 and 2026 and open exactly what we sent each time.

…/items/gulf-coast-2026-27 · Submissions

**Full application**LockedRound 2

SentNov 14, 2026 · 9:02 PM

ByMaya K.

HowOnline form

RefGCF-77120

PDF Narrative-final.pdf XLSX Budget.xlsx · 5 answers snapshot

**Letter of intent**LockedRound 1

SentSep 30, 2026

ByD. V.

HowEmail

Ref–

…/sponsors/funders/gulf-coast-community-fund

G

**Gulf Coast Community Fund**\
Community foundation · relationship: Warm · 3 seasons

- 2026–27 · Equipment grantSubmitted · asked $8,000 · 2 submittals
- 2025–26 · Equipment grantAwarded $6,000 · worth it 5/5"Ask early for the site visit; they fill up."
- 2024–25 · Rookie grantDeclined · worth it 2/5"Too generic. Use real student quotes."

Asked$19,000

Received$6,000

Win rate1 of 2

7 · Permissions

## Role defaults, per-person overrides, and requests

Three layers. Each role has a default set of permissions. A Lead can override any single permission for one person, either granting it or taking it away. Anyone without access sees a "Request access" button instead of the app. The calendar copies role defaults onto each person once; this app instead looks them up live, so changing someone's role in Admin changes what they can do here right away. Overrides survive role changes.

**No access**Sees the tile and a request button.–

**Read only**Browse lists, records, files and retros.view

**Contributor**Work on what you're assigned to; suggest new prospects.+ suggest · edit assigned · comment

**Manager**Create, edit anything, assign, record decisions.+ create · edit_any · assign · record_decision

The levels are presets in the grid's "Quick set" menu. Underneath, it's always the individual permissions below.

| Permission | Student | Captain / Sub-team lead | Mentor | Business mentor | Parent only | Lead | Finance lead | Team Admin |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Seeing |  |  |  |  |  |  |  |  |
| **view**Open the app, lists, records, files, retros | – | ? | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **view_amounts**See dollar amounts asked, awarded, paid to | – | – | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **view_contacts**See funder contact names, emails, phones | – | – | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **view_confidential**Open records marked confidential; private funder notes | – | – | – | ✓ | – | ✓ | ✓ | ✓ |
| Working |  |  |  |  |  |  |  |  |
| **suggest**Add a prospect that waits for approval | – | ✓ | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **edit_assigned**Edit, upload and record submissions on records you're assigned to | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **comment**Comment on records you can see | ✓ | ✓ | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **create**Add opportunities directly | – | – | – | ✓ | – | ✓ | ✓ | ✓ |
| **edit_any**Edit any record, including confidential toggle | – | – | – | ✓ | – | ✓ | ✓ | ✓ |
| **assign**Assign people and roles | – | ✓ | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **record_decision**Mark awarded or declined, enter amounts and payment | – | – | – | ✓ | – | ✓ | ✓ | ✓ |
| **manage_funders**Edit funder profiles, contacts, website listing | – | – | – | ✓ | – | ✓ | ✓ | ✓ |
| Running the app |  |  |  |  |  |  |  |  |
| **approve**Approve suggested prospects and access requests | – | – | – | – | – | ✓ | ✓ | ✓ |
| **delete**Archive records and remove files (soft delete) | – | – | – | – | – | ✓ | ✓ | ✓ |
| **export**Download CSV | – | – | ✓ | ✓ | – | ✓ | ✓ | ✓ |
| **settings**Statuses, checklist templates, season, goal | – | – | – | – | – | ✓ | ✓ | ✓ |
| **manage_permissions**Edit this grid and overrides | – | – | – | – | – | – | – | ✓ |

✓ on by default · – off by default · ? waiting on your answer (Q1). A Student with no view can still be assigned to a record; assignment alone lets them open that one record. "Business mentor" means a Mentor with area Business. "Parent only" applies to parent-only accounts; a mentor who is also a parent keeps mentor defaults.

…/sponsors/admin/permissions?tab=people

Person

view

amounts

contacts

create

edit_any

decision

**Riley P.**Team Captain

RoleOnOff

RoleOnOffoff

RoleOnOffoff

RoleOnOff

RoleOnOffoff

RoleOnOffoff

**Sam W.**Mentor · Drive Team

RoleOnOffon

RoleOnOff

RoleOnOffon

RoleOnOffoff

RoleOnOffoff

RoleOnOffoff

Each cell is Role (follow the role default), On or Off. Overrides carry who set them, when, and an optional note and end date (like profile access grants).

team9181.org/portal/sponsors

GRN · Grants & Sponsors

#### You don't have access yet

Grants & Sponsors is open to mentors and Leads. Ask for access and a Lead will get a notice.

What do you need?

Why (optional)

Requests land in Sponsors → Requests next to suggested prospects. Approving one sets the matching overrides; the person gets a portal notice and an email.

**Effective permission**, in order: active account required → Team Admin always yes → a per-person override, if set and not expired → the role default. Record-level checks then apply: confidential records need `view_confidential` or an assignment; `edit_assigned` applies only to records you're on. The same logic runs in a SQL function (`funding_can(uid, perm)`) used by Row Level Security, so nothing depends on the page hiding a button.

8 · Data model

## Tables, columns and relationships

All in one migration, `0011_funding.sql`, after the public calendar list (0010). Tables are prefixed `funding_`. Every table has Row Level Security on and uses the permission function above. Files go in a new private Storage bucket, `funding`, served through short-lived signed links the same way profile photos are.

```mermaid
erDiagram
  funders ||--o{ funder_contacts : has
  funders ||--o{ funding_items : "asked via"
  funding_items ||--o| funding_items : "rolled over from"
  funding_items ||--o{ funding_assignees : "worked by"
  funding_items ||--o{ funding_tasks : checklist
  funding_items ||--o{ funding_dates : dates
  funding_items ||--o{ funding_responses : "Q and A"
  funding_items ||--o{ funding_submissions : submittals
  funding_items ||--o{ funding_documents : files
  funding_submissions ||--o{ funding_documents : "sent with"
  funding_items ||--o{ funding_obligations : "we owe"
  funding_items ||--o| funding_retros : retro
  funding_items ||--o{ funding_activity : history
  funding_statuses ||--o{ funding_items : status
  profiles ||--o{ funding_assignees : member
  profiles ||--o{ funding_perm_overrides : overrides
  funding_perms ||--o{ funding_role_defaults : defaults
  funding_perms ||--o{ funding_perm_overrides : key
  funding_dates |o--o| calendar_events : "on calendar"
```

#### funders

One row per organization, kept forever.

- `id`uuid pk
- `name`text, unique
- `kind`company · corp_foundation · foundation · government · school · program · community · individual
- `website, logo_path`text
- `focus, connection, restrictions`text
- `matching_program`bool + matching_notes
- `owner_id`→ profiles
- `relationship`warm · neutral · cold
- `show_on_site, site_tier, site_name`public listing
- `private_notes`text (view_confidential)
- `created_by, created_at, updated_at, archived_at`

#### funder_contacts

Read only with view_contacts.

- `id`uuid pk
- `funder_id`→ funders
- `name, title, email, phone`text
- `preferred`email · phone · text · in_person
- `is_primary`bool
- `notes`text

#### funding_items

One ask, one season. The center of everything.

- `id, slug`uuid pk, readable url key
- `funder_id`→ funders
- `previous_id`→ funding_items (roll-over chain)
- `kind`grant · sponsorship · in_kind · matching
- `title, season`text, e.g. '2026-27'
- `status`→ funding_statuses.key
- `priority`high · medium · low
- `apply_url, account_hint, eligibility`text
- `recurring, cadence, usual_open_month, usual_due_month`
- `amount_min, amount_max, amount_requested`numeric(10,2)
- `categories`text\[\]
- `confidential`bool
- `decision, decision_date`awarded · partial · declined · waitlisted · withdrawn
- `amount_awarded, inkind_value, inkind_desc, paid_to`
- `funds_received_on, period_start, period_end`date
- `spending_rules, reviewer_feedback`text
- `progress_override`int 0–100, null = computed
- `owner_id, created_by, created_at, updated_at, archived_at`

#### funding_statuses

Editable list behind the stepper and blocks.

- `key`text pk
- `label, color, sort`
- `grp`pipeline · progress · waiting · won · closed
- `step`which stepper step it belongs to

#### funding_assignees

- `item_id, user_id`pk
- `role`owner · writer · reviewer · data · submitter
- `added_by, added_at`

#### funding_tasks

Checklist; drives progress. Templates in funding_task_templates (kind, label, sort).

- `id, item_id`
- `label, sort`
- `assignee_id, due_on`
- `done_at, done_by`

#### funding_dates

- `id, item_id`
- `type`opens · loi_due · draft_due · app_due · decision · funds · report_due · thanks_due · site_visit · custom
- `label, at, has_time, approx`
- `done_at, done_by`
- `calendar_event_id`→ calendar_events, null if off

#### funding_responses

Questions and pasted answers. The answer bank is a view over final rows with in_bank.

- `id, item_id, sort`
- `prompt, answer`text
- `limit_value, limit_unit`int, chars · words · none
- `stage`draft · review · final
- `in_bank, topics`bool, text\[\]
- `source_id`→ funding_responses (reused from)
- `updated_by, updated_at`

#### funding_submissions

Insert only. No update or delete policy.

- `id, item_id, round_no`
- `round`loi · full · revision · report
- `submitted_at, submitted_by, method`
- `reference, amount_requested`
- `answers`jsonb snapshot \[{prompt, answer, limit}\]
- `notes`jsonb append-only \[{by, at, text}\]

#### funding_documents

- `id, item_id`
- `submission_id`null unless sent
- `tag`draft · supporting · submitted · award_letter · report · receipt · photo · other
- `title, storage_path, mime, size_bytes`
- `version, replaces_id`version chain
- `funder_library`bool: reusable across this funder's records
- `uploaded_by, uploaded_at, deleted_at`

#### funding_obligations

The thank-you queue.

- `id, item_id`
- `type`thanks · logo_robot · logo_shirt · website · social · site_visit · report · custom
- `label, due_on, owner_id`
- `done_on, done_by, proof_url, proof_doc_id`

#### funding_retros

- `item_id`pk
- `went_well, change_next, tips_next_year`text
- `hours_spent, worth_it`int, 1–5
- `reapply`yes · maybe · no
- `relationship`copied to funder on save
- `written_by, updated_at`

#### funding_activity

Trigger-written log plus comments, like profile_changes.

- `id, item_id, actor_id, at`
- `kind`created · status · field · upload · submission · decision · assign · comment
- `detail`jsonb (field, old, new)
- `body`comment text

#### Permissions

- `funding_perms`key, label, description, grp, sort
- `funding_role_defaults`role_key, perm
- `funding_perm_overrides`user_id, perm, allow, note, expires_at, set_by, set_at
- `funding_access_requests`id, user_id, level, item_id?, reason, status, decided_by, decided_at
- `funding_role_key(profile)`student · student_leader · mentor · mentor_business · parent · lead · lead_finance · team_admin

#### funding_settings

Single row.

- `season_start_month`default 8 (August)
- `current_season`'2026-27'
- `season_goal`numeric
- `max_upload_mb`default 25

#### Storage

Private bucket `funding`. Path `items/{item_id}/{document_id}/{filename}`, and `funders/{funder_id}/logo.*`. Uploads and downloads go through server actions that check the permission function first, then hand out a signed link valid for 10 minutes. Nothing in the bucket is public; website logos are copied to `public/sponsors/` only if Q4 goes ahead.

#### Nothing is hard-deleted

Records and funders get `archived_at`; files get `deleted_at` and stay in storage for 30 days. Submissions can't be deleted at all. The point of the app is next year's memory, so an accident shouldn't erase it.

9 · Routes & rollout

## Where things live, and in what order

#### Routes under app/portal/sponsors/

| / | Landing page |
| --- | --- |
| /items | Blocks or Explorer (`?view=`) |
| /items/new | New opportunity |
| /items/\[slug\] | Flow page (`?tab=`) |
| /funders, /funders/\[slug\] | Funder list and history |
| /answers | Answer bank search |
| /requests | Suggested prospects + access requests |
| /admin/permissions | Role grid + people tab |
| /admin/settings | Season, goal, statuses, checklist templates |

#### Portal wiring

- In `lib/portal-apps.ts`: drop `soon: true` from the existing `sponsors` tile and replace the role filter with a check on `view`. People without it still see the tile, which opens the request page.
- Swap `requireLead` in the page for a new `requireFundingPerm("view")` guard that redirects to the request page.
- New code in `lib/funding.ts` (types, field lists, status groups) and `lib/funding-server.ts` (loaders, permission check, signed links), following the Profile app's split.
- Calendar link uses the existing calendar server helpers with a new "Grants" category.

v1 · core**Track and work**

- Funders, contacts, opportunities, statuses
- Assignees, checklist, progress bar, dates
- Blocks + Explorer views with sort, filters, saved views
- Flow page: Work, Files, Submissions, About, Activity
- Permission grid, overrides, access requests
- Landing page

v1.1 · close the loop**Award and remember**

- Decision + After award tab, thank-you queue
- Retro tab and "Roll over to next season"
- Answer bank
- Dates on the Team Calendar
- CSV export

v1.2 · connect**Public site and money**

- Public Sponsors page reads funders (replaces the hand-edited list)
- Spending rules handed to Finances / Purchases
- Email digests: due this week, thank-yous owed
- Import last seasons from a spreadsheet

10 · Open questions

## Decisions for you before the build

Each has my recommendation. Answer in the thread, even just "go with the recommendations", and I'll start v1.

1. Should students get read-only access by default, or only Team Captains and Sub-Team Leads, or nobody until they request it?**Recommend:** Captains and Sub-Team Leads get read-only; other students request it or get it by being assigned. Students still see the parts they work on.
2. Should dollar amounts be hidden from people who can otherwise see the app (a separate `view_amounts`)?**Recommend:** yes, as drawn. Mentors on by default, students off.
3. What is a "season" for money purposes? FRC year (Aug 1 to Jul 31), school year, or calendar year?**Recommend:** Aug 1 to Jul 31, labelled "2026–27", set in settings so Finance can change it.
4. Should funders marked "show on website" drive the public Sponsors page, replacing the hand-edited `lib/sponsors.ts` list?**Recommend:** yes, in v1.2. Until then the two are separate, and I'll import today's list as funders so nothing is retyped.
5. Build this app's permissions as a portal-wide system (one set of tables for every app) that the placeholder Permissions app can later show, or keep it app-specific like the calendar?**Recommend:** app-specific now, matching the calendar's shape, and unify both in the Permissions app later. It keeps this build small.
6. Which dates go on the Team Calendar, and who sees them there?**Recommend:** off by default per date; when on, visible to the people who can see the opportunity, never public.
7. Should parent-only accounts ever see this app?**Recommend:** no by default. A Lead can grant one through an override (for example, a parent who handles a company match).
8. Is 25 MB per file and the Supabase free tier's 1 GB storage enough, or should large photo sets stay in Google Drive with a link?**Recommend:** 25 MB cap, and a "link instead" option on uploads for photo albums and videos.