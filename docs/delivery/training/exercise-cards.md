# Exercise cards (SUP-11)

One card per module; print one per trainee (A6 landscape, two to a page).
Each card: **Goal · Steps · Check**. Use your own trainee account
(`traineeNN`) and add your number to every record you create (e.g.
"Laptop 07") so trainees do not collide.

## Course A — Administrator

**A1 Orientation** — Goal: find your way. Steps: open every screen in Administration and Data administration; open Licence. Check: write down your edition, named agents used / allowed, and the CI limit.

**A2 Organisations, people, teams** — Goal: set up a team. Steps: Records → Location "Site NN"; Records → Team "Team NN"; two people with emails `aNN@training.test`, `bNN@training.test`; add both to Team NN. Check: Team NN's Members tab lists both.

**A3 Accounts and access** — Goal: control who can do what. Steps: Users → New user for `aNN` (Service Desk Agent, one organisation) and `bNN` (Portal user); sign in as each in a private window; disable `bNN`. Check: `aNN` sees only that organisation's tickets; `bNN` is refused.

**A4 Service catalogue** — Goal: offer a service. Steps: Records → Service "Printing NN" with subcategories "New printer", "Printer fault"; add to the contract of client "Gulf Logistics". Check: as a Gulf Logistics portal user the service appears; as another client's user it does not.

**A5 Service levels** — Goal: a working SLA. Steps: SLT "P2 TTR 8h NN"; SLA "SLA NN"; link to Printing NN on the contract; Business hours "Sun–Thu NN" 08:00–17:00 with a holiday next week. Check: raise a P2 request; its TTR deadline matches your manual calculation.

**A6 Request forms (Pro)** — Goal: collect the right details. Steps: Request forms → New printer: questions Location (choice), Cost centre (text, required), Needed by (date); Preview. Check: raise the request in the portal; answers show under Request details.

**A7 Approvals (Pro)** — Goal: require approval. Steps: approval rule on "New printer": approver = requester's manager. Raise as `bNN` (manager `aNN`); as `aNN` reject with a comment; raise again; approve. Check: the requester saw the rejection comment; second request moved on.

**A8 Assignment** — Goal: automatic routing. Steps: rule "Service = Printing NN → Team NN" above the catch-all; Test with a sample; raise by portal and by email. Check: both tickets land in Team NN's queue.

**A9 Notifications** — Goal: alert on urgent tickets. Steps: rule "Created, priority 1 → Team NN", Test mode, test address yours; raise a P1. Check: test email received, Recently sent shows it; switch On.

**A10 Auto-close** — Goal: tidy resolved tickets. Steps: set 5 days with a 2-day reminder; Run now. Check: read the outcome list.

**A11 Change governance (Pro)** — Goal: proportionate control. Steps: make the test plan optional for routine changes; blackout "Weekend NN" this Friday–Saturday. Check: a change planned on Friday is flagged on the calendar.

**A12 Knowledge settings** — Goal: review cycle. Steps: review period 90 days; publish an article through review. Check: the article shows a review date 90 days ahead.

**A13 Data import** — Goal: clean load. Steps: import `sample-import/people-20.csv` to Person; key email; Preview; fix the two error rows; run; download the report. Check: 20 created (or updated), 0 errors.

**A14 Reporting** — Goal: one useful query. Steps (Pro): Queries → "Open P1/P2 by team NN"; export to Excel. (Ent) run Audit. Check: the export opens with your columns.

**A15 Branding** — Goal: look and language. Steps: change accent colour and logo in the training tenant; switch to Arabic and back. Check: portal shows the new colour.

**A16 Support** — Goal: a good support ticket. Steps: write a mock ticket for "notifications not sent" with all required details. Check: trainer reviews against the checklist (what, expected, actual, reference, time, screenshot).

## Course B — Agent

**B1** Sign in; set up MFA; store recovery codes; open a ticket from the bell. Check: MFA active on your profile.

**B2** From the phone script (trainer reads it), log an incident; save a draft; finish it; post one public update and one private note. Check: as the caller in the portal, only the public update shows.

**B3** Dispatch your ticket to Team NN; your partner takes it from My team's queue. Check: it is assigned to your partner.

**B4** Put a ticket on hold with a reason and yesterday's next-action date; see it overdue; resume; resolve. Check: caller sees Resolved and can Confirm or Reopen.

**B5** Override priority (with a reason); mark a second ticket as duplicate of the first; log 30 minutes. Check: Time logged shows 30 min.

**B6** Work a portal request with form answers; approve one and reject one (Pro). Check: the requester sees the rejection comment.

**B7** Declare a major incident; link two children; send one update to all callers. Check: banner on the dashboard; update in each child's log.

**B8** From the SLA dashboard, open your team's oldest at-risk ticket and act on it. Check: it leaves "at risk" or you have taken it.

**B9** Write an FAQ from a resolved ticket; submit for review. Check: status is "Submitted".

**B10 (Pro)** In Problem trends find a recurring group; open a problem; record a root cause; create a known error. Check: known error appears in Knowledge for agents.

**B11 (Pro)** Raise a normal change with plans and risk answers; plan it; record a CAB decision (as approver trainee). Check: it moves to Planned / Approved.

**B12** Filter open P2 incidents; share the address with your partner; export 4 columns to Excel; open a server's impact view. Check: partner sees the same list.
