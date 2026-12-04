# SUP-11 — Training courses

**Status:** draft for Delivery and Support review · **Use in:** phase 7 of the implementation method (IMP-01) and for new customer staff after go-live

Three instructor-led courses, plus self-service material for end users.

| Course | Audience | Length | Group size | Delivered |
|---|---|---|---|---|
| **A. Administrator** | The customer's service desk administrators and process owners | 2 days (or 4 half-days online) | up to 8 | Before UAT ends, so admins can make fixes themselves |
| **B. Agent** | Every agent, team lead and approver | 1 day (or 2 half-days online) | up to 12 | In the 2 weeks before go-live |
| **C. Train-the-trainer** | The customer's internal trainers (usually 1–3 senior agents or admins) | 1 day + 1 co-delivered agent course | up to 4 | Before the agent courses, for customers over ~50 agents |
| End users | Everyone who raises requests | No course | — | Portal guide (DOC-02) and a one-page quick start in the go-live email |

All courses run in a **training tenant** loaded with the standard demonstration data (a fictitious UAE IT provider and ten client companies, six months of tickets: see GTM-01). Each trainee gets their own accounts. Exercises use that data, so nothing touches the customer's staging or production tenant. Where the customer's own configuration is ready, the last exercise of each day repeats in their staging tenant.

Edition notes: modules marked **(Pro)** need Professional or Enterprise and are dropped for Essentials customers; **(Ent)** needs Enterprise.

---

## A. Administrator course (2 days)

**After this course an administrator can** run the service desk day to day without Arcus: add people and accounts, change the catalogue, SLAs and rules, keep data clean, and know when to call support.

**Prerequisites:** the agent course content (or agent course first); the customer's solution design document.

### Day 1 — people, catalogue, service levels

| Time | Module | Aims | Hands-on exercise |
|---|---|---|---|
| 0:30 | A1 Orientation | How the product is organised: staff app, portal, Administration menu; editions and the licence page | Find each Administration screen; read the licence page (edition, agents used, limits) |
| 1:15 | A2 Organisations, people, teams | Organisations and locations; people and teams; who is an agent | Add a location, a team and two people; add them to the team |
| 1:15 | A3 Accounts and access | Users screen; staff profiles and what each may do; allowed organisations; password + MFA, single sign-on, break-glass; disabling an account | Create an agent and a portal user; restrict the agent to one organisation; sign in as each; disable one and show it is refused |
| 1:00 | A4 Service catalogue | Service families, services, subcategories; what the portal offers and why (customer contracts) | Add a service with two subcategories and offer it to one client organisation |
| 1:15 | A5 Service levels | SLTs and SLAs; customer contracts; business hours and holidays; how deadlines are worked out; the SLA dashboard | Create an SLA (TTR 8 h for P2), put the service in a Sun–Thu 08:00–17:00 window with a holiday; raise a ticket and read its deadline |
| 0:45 | A6 Request forms (Pro) | Questions per service and subcategory; required fields; preview | Build a 3-question form; raise a request in the portal and see the answers |
| 0:30 | Review | Knowledge check 1 (10 questions) | |

### Day 2 — routing, automation, data, governance

| Time | Module | Aims | Hands-on exercise |
|---|---|---|---|
| 1:00 | A7 Approvals (Pro) | Approval rules, approvers and stand-ins, the approver's view in staff app and portal | Add an approval rule to a subcategory; raise, reject with a comment, raise again and approve |
| 1:00 | A8 Assignment and dispatch | Assignment rules (first match wins), team notification, team queues; testing a rule | Write two rules; use **Test** to predict routing; raise tickets by portal and email and check where they land |
| 1:00 | A9 Notifications and the bell | Rules (when / to whom / only when), field tokens and links, Test mode, SLA 75 % / 100 % triggers, recently sent | Create a "high priority created" rule in Test mode, trigger it, then switch it On |
| 0:30 | A10 Auto-close and email to ticket | Auto-close days and reminders; how mail becomes a ticket and replies land on it | Set auto-close to 5 days with a 2-day reminder; run it now and read the outcome |
| 0:45 | A11 Change governance (Pro) | Plan rules per change type; risk questionnaire and thresholds; blackout windows; CAB roles | Make the test plan optional for routine changes; add a blackout over a weekend; see it flagged on the calendar |
| 0:30 | A12 Knowledge settings | Reviewer profiles; review period; what reaches the portal | Change the review period to 90 days; publish an article through review |
| 1:00 | A13 Data import and sync | Import wizard: mapping, keys, dry run, reports; sync sources; limits (2,000 rows per import); what cannot be imported (tickets) | Import 20 people from the sample CSV: dry run, fix the two error rows, run, download the report |
| 0:30 | A14 Reporting and data quality | Dashboards, saved queries, export; audit rules for data quality | Save a query "open P1/P2 by team" and export it; run the audit |
| 0:30 | A15 Branding and portal | Name, colour, logo; languages and right-to-left; email domains and self-registration | Change the accent colour and logo in the training tenant; switch to Arabic and back |
| 0:30 | A16 Working with Arcus support | What to change yourself vs. raise with support; severity levels; what to include in a ticket; release notes | Raise a mock support ticket with the right details |
| 0:30 | Assessment and close | Knowledge check 2 (15 questions), feedback form | |

---

## B. Agent course (1 day)

**After this course an agent can** handle tickets from arrival to closure, keep customers informed, meet SLAs, and use and improve the knowledge base.

**Length:** about 6¾ hours of content for Essentials; with the Professional modules (B6 approvals, B10, B11) about 8¼ hours, so run Professional and Enterprise agent courses as two half-days or drop B12 into self-study.

**Prerequisites:** none. Bring a phone with an authenticator app if the customer uses password sign-in.

| Time | Module | Aims | Hands-on exercise |
|---|---|---|---|
| 0:30 | B1 Getting in and around | Sign-in (SSO or password + MFA, recovery codes); dashboard; sidebar; Ctrl+K; the bell; light/dark; language | Sign in, set up MFA, find your assignments, open a ticket from the bell |
| 1:00 | B2 Incidents | Logging (caller, service, category, impact × urgency → priority); possible duplicates; drafts; public update vs private note; attachments | Log an incident from a phone call script; save a draft and finish it; post one public and one private entry |
| 0:45 | B3 Routing and the team queue | Assign, dispatch to team, My team's queue and **Take it**; re-assign | Dispatch a ticket to your team; a partner takes it |
| 0:45 | B4 Working a ticket to closure | On hold (reason + next-action date, overdue holds); resume; resolve with code and text; reopen; auto-close; what the customer sees | Take a ticket through hold → resume → resolve; check the portal view as the caller |
| 0:30 | B5 Handling tools | Priority override (with a reason); mark as duplicate; cancel; log time; Time logged | Override priority on one ticket; mark another as a duplicate; log 30 minutes |
| 0:45 | B6 Service requests and approvals | Request details from forms; approvals waiting for me (Pro); pending for the customer | Work a portal request with form answers; approve one and reject one with a comment |
| 0:30 | B7 Major incidents | Declaring major, linking children, stakeholder updates, the dashboard banner | Declare a major incident, link two children, send an update to all callers |
| 0:30 | B8 SLAs | Deadlines on the ticket; at risk / breached; SLA dashboard and drill-down; how hold pauses time | From the SLA dashboard, find your team's at-risk tickets and act on the oldest |
| 0:45 | B9 Knowledge | Searching before solving; writing an FAQ; submit for review; review and publish (reviewers); "Was this helpful?" | Write an FAQ from a ticket you resolved and submit it |
| 0:45 | B10 Problems (Pro) | Problem trends; opening a problem from recurring incidents; root cause; known errors | Find a recurring group in Problem trends, open a problem, record a root cause, create a known error |
| 0:45 | B11 Changes (Pro) | Change types; plans; risk questionnaire; CAB & plans tab; change calendar and clashes; post-implementation review | Raise a normal change, fill plans and risk, plan it, and read the CAB decision recorded by the trainer |
| 0:15 | B12 Finding things | Lists, filters, advanced search, saved queries, export | Find all your P2 tickets resolved this month and export them |
| 0:30 | Assessment and close | Knowledge check (15 questions) and a practical: one ticket, start to finish, observed | |

For **team leads and approvers** add 30 minutes: dashboards, SLA dashboard by team, Time logged report, approvals and CAB decisions.

---

## C. Train-the-trainer (1 day + co-delivery)

**After this course a trainer can** deliver the agent course to new staff, using the standard materials, and keep the materials in step with the customer's configuration.

**Prerequisites:** attended the agent course and passed its assessment; at least two weeks using the product (staging or production).

| Time | Module | Content |
|---|---|---|
| 0:45 | C1 The course kit | Trainer guide, slides, exercise cards, the training tenant, reset procedure, assessments and answer keys |
| 1:00 | C2 Adult learning in practice | Short demo → do → check rhythm; handling mixed ability; online vs in-room delivery |
| 1:00 | C3 Tailoring to the customer | Swapping demo screens for the customer's services, teams and SLAs; dropping modules for their edition; keeping a "local changes" page |
| 1:30 | C4 Teach-back | Each trainer delivers two agent modules (B2–B11) to the group; feedback against the checklist |
| 0:45 | C5 Running the training tenant | Creating trainee accounts; resetting exercise data between courses; what never to do in production |
| 0:30 | C6 Keeping current | Reading release notes; updating materials after a release; when to ask Arcus |
| 0:30 | C7 Certification | How certification works; next steps |

**Co-delivery:** each new trainer delivers half of one real agent course with the Arcus trainer present. **Certified** when the teach-back and co-delivery checklists are both passed.

---

## Materials

The materials marked "To make" below now have drafts in [`training/`](training/README.md) (2026-12-04): slide outlines, trainer guide, exercise cards, training-tenant procedure, sample import files, knowledge checks with keys, assessment checklists, end-user quick start, attendance / feedback / certificate, and a [pilot course outline](training/pilot-course.md). Still open: slide and certificate layout, setting up the training tenant, and running the pilot.

| Item | A | B | C | Status |
|---|---|---|---|---|
| Course outline (this document) | ✓ | ✓ | ✓ | Draft |
| Slide deck per course (Arcus brand, customer logo slot) | ✓ | ✓ | ✓ | **To make** |
| Trainer guide with timings, demo script per module, common questions | ✓ | ✓ | ✓ | **To make** |
| Exercise cards (one per module: goal, steps, check) | ✓ | ✓ | — | **To make**; content from the exercise columns above |
| Training tenant with demo data and trainee accounts (`trainee01`…`trainee12`, per role) | ✓ | ✓ | ✓ | Demo data exists (`backend/scripts/demo-data/`); a training tenant and a reset procedure are **to set up** |
| Sample import files (people, locations, CIs with two deliberate errors) | ✓ | — | — | **To make** |
| Knowledge checks with answer keys | ✓ | ✓ | — | **To make** |
| Practical assessment checklist (agent) and teach-back / co-delivery checklists | — | ✓ | ✓ | **To make** |
| Agent guide and portal guide (DOC-02) | ✓ | ✓ | ✓ | In this delivery pack |
| UAT scripts (IMP-05), used as extra practice | ✓ | ✓ | — | In this delivery pack |
| End-user quick start (one page) | — | — | — | **To make**, from the portal guide |
| Attendance sheet and feedback form | ✓ | ✓ | ✓ | **To make** |
| Certificate of completion | ✓ | ✓ | ✓ | **To make** |

Arabic versions of slides, exercise cards and the quick start are a follow-up, alongside the Arabic guides (DOC-02).

## Records

For each delivery keep: date, trainer, attendees and their roles, modules covered (and any dropped for edition), knowledge check scores, feedback summary. The **training completion report** for phase 7 is the list of day-one agents and admins against attendance; target ≥ 90 % of agents and 100 % of admins.

## Commercial

The number of included training days per edition and the price of extra days are set by Commercial with the quote tool (GTM-06). Suggested starting point for discussion: Essentials 1 agent course; Professional 1 admin + 2 agent courses; Enterprise 1 admin + 4 agent courses + train-the-trainer.
