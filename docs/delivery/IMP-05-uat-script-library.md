# IMP-05 — UAT script library

**Status:** draft for Delivery review · **Use in:** phase 6 of the implementation method (IMP-01) · **Workbook:** [IMP-05-uat-scripts.xlsx](IMP-05-uat-scripts.xlsx) (the same scripts, with columns for results and a defect log)

These are the standard user acceptance tests for Arcus Service Desk, one set per practice. They were built from the product's real screens and from the internal test-case workbook (`Intertec_Servicedesk_Test_Cases.xlsx`, sheets *UAT Tests* and *Smoke Checklist*); the **Source** column names the workbook test or product area each one comes from. Scripts only cover what the product does today.

## How to use them

1. **Adapt** before UAT: replace sample services, teams and priorities with the customer's (solution design, IMP-01 phase 2). Remove scripts for practices or editions not in scope; Problem, Change, request forms and approvals need Professional or Enterprise (the **Edition** column gives the lowest edition for each script).
2. **Prepare** test accounts, one per role used (Service Desk Agent, Support Agent, Problem Manager, Change Supervisor / Implementor / Approver, Service Manager, Administrator, Portal user, Portal power user) and the data in each *Preconditions* cell.
3. **Run** in the customer's staging tenant, in the order given (some scripts use the ticket made by the one before).
4. **Record** in the workbook: Pass / Fail / Blocked, actual result, tester, date. Every Fail gets a defect (severity 1 blocker – 4 cosmetic).
5. **Sign off** when no severity 1–2 defect is open (IMP-01, phase 6).

Roles are the product's staff profiles. "End user" means someone using the self-service portal.


## Summary

| Practice | Scripts | Lowest edition |
|---|---|---|
| [Incident management](#incident-management) | 13 | Essentials |
| [Service request management](#service-request-management) | 12 | Essentials |
| [Problem management](#problem-management) | 6 | Professional |
| [Change management](#change-management) | 9 | Professional |
| [Knowledge management](#knowledge-management) | 5 | Essentials |
| [Service level management](#service-level-management) | 7 | Essentials |
| **Total** | **52** | |

## Incident management

### UAT-INC-01 — Log an incident with live priority

**Role:** Service Desk Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-034, UAT-129

**Preconditions:** Signed in as an agent. Services and categories configured.

**Steps**

1. Open Incidents > + New incident.
2. Enter subject, description, caller, service and category.
3. Change urgency and impact and watch the priority.
4. Click Submit incident.

**Expected:** Priority is worked out as you change urgency and impact (agreed matrix). The incident is created with a reference (I-…) and status New.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-02 — Possible duplicates and save draft

**Role:** Service Desk Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Ticket handling

**Preconditions:** An open incident exists for the same caller or service.

**Steps**

1. Start a new incident for the same caller with a similar title.
2. Check the 'possible duplicates' panel.
3. Click Save draft, leave the page, open My drafts and reopen it.
4. Submit the incident.

**Expected:** Likely originals are suggested. The draft keeps every value; submitting removes it from My drafts.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-03 — Assignment rule dispatches to a team

**Role:** Administrator, then Support Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** Team dispatch

**Preconditions:** An assignment rule routes the chosen service to team 'Network'. The tester is a member of that team.

**Steps**

1. As administrator open Administration > Assignment rules and use Test with the service: note the rule.
2. As an agent log an incident for that service with no team or agent.
3. As a Network team member open My team's queue and click Take it.

**Expected:** The incident is Dispatched to the Network team (team emailed if team notification is on). Take it assigns it to the tester; a second person gets 'already taken'.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-04 — Assign, hold, resume, resolve, close

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-036, UAT-130

**Preconditions:** An incident assigned to the tester.

**Steps**

1. Open the incident.
2. Put on hold: choose a reason and a next-action date.
3. Check the On hold banner and My Assignments.
4. Resume / re-assign.
5. Mark as resolved with a resolution code and text.
6. Close.

**Expected:** Hold needs both reason and date. Each step changes the status and is in History with user and time. Resolve is blocked without resolution text.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-05 — Overdue hold shows first

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** On hold

**Preconditions:** An incident on hold whose next-action date has passed (prepare by setting the date to today and testing tomorrow, or use the demo data).

**Steps**

1. Open the Incidents list, filter Show = Overdue holds.
2. Open Dashboard > My Assignments.

**Expected:** The incident reads 'overdue' in red, appears under the filter and sorts first in My Assignments.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-06 — Public update versus private note

**Role:** Support Agent + End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-037

**Preconditions:** An open incident with a caller who has a portal account.

**Steps**

1. Post an update for the caller.
2. Add a private note.
3. Sign in as the caller and open the ticket in the portal.

**Expected:** The caller sees the public update only. The private note is visible to staff only.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-07 — Declare a major incident and update stakeholders

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** Major incidents

**Preconditions:** Three open incidents about the same outage.

**Steps**

1. Open one incident and declare it major.
2. Link the other two as child incidents.
3. Send a stakeholder update: post to children, notify callers.
4. Open the Dashboard.

**Expected:** The incident shows a 'Major' badge; children show their parent; the update is on every log and callers get an email with the reference in the subject. A red banner on the dashboard names the major incident.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-08 — Priority override with a reason

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Ticket handling

**Preconditions:** An open incident at priority 3.

**Steps**

1. In the Handling card choose Override priority = 2, give a reason.
2. Check the private log and the priority in the list.

**Expected:** Priority is 2 everywhere (lists, SLA deadlines); the reason, the person and the previous impact/urgency are shown on the ticket.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-09 — Mark as duplicate

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Ticket handling

**Preconditions:** Two open incidents for the same problem.

**Steps**

1. On the newer one choose Mark as duplicate and pick the original.
2. Open the original.

**Expected:** The duplicate is resolved with 'Duplicate of <ref>'; the original has a private-log line linking it.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-10 — Log time on an incident

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Low · **Source:** Ticket handling

**Preconditions:** An incident the tester works on.

**Steps**

1. In the Handling card log 45 minutes with a note.
2. Open Time logged and filter on the last 7 days.

**Expected:** The entry shows on the ticket with totals per agent and in the Time logged report.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-11 — Email to ticket

**Role:** End user (by email) · **Edition:** Essentials+ · **Priority:** High · **Source:** Email to ticket

**Preconditions:** The support mailbox is connected.

**Steps**

1. Send an email to the support mailbox from a known user.
2. Reply to the acknowledgement or a notification with [I-…] in the subject.

**Expected:** A new incident is created for that caller and an acknowledgement with its reference is sent. The reply is added to the same incident's log, not a new ticket.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-12 — Auto-close a resolved incident

**Role:** Administrator · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Auto-close

**Preconditions:** Auto-close on (agreed number of days). A resolved incident older than that.

**Steps**

1. Open Administration > Auto-close, check the settings.
2. Click Run now.

**Expected:** The old resolved incident is closed; one inside the reminder window gets a reminder; the run lists each outcome.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-INC-13 — Service Desk Agent cannot resolve

**Role:** Service Desk Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-082, UAT-084

**Preconditions:** An assigned incident.

**Steps**

1. Open the incident and look for Mark as resolved, Close, Delete.

**Expected:** Only the actions of the profile are offered (assign, dispatch); resolve, close and delete are not.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

## Service request management

### UAT-REQ-01 — Raise a request from the portal

**Role:** End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-018, UAT-020, SMK-007

**Preconditions:** The user's organisation has a customer contract with services.

**Steps**

1. Sign in to the portal, click Raise a request.
2. Pick a service and the 'More precisely' option.
3. Enter title, description, urgency; attach a small PDF.
4. Submit request.

**Expected:** Request created with a reference (R-…); listed under My requests > Open with an 'Expected by' date.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-02 — Service form with required questions

**Role:** End user · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-019, UAT-070

**Preconditions:** An administrator saved a request form for the service (one required question).

**Steps**

1. Raise a request for that service, leave the required question empty, submit.
2. Answer every question, submit.
3. As an agent open the request.

**Expected:** Submit is blocked until required questions are answered. The answers show as 'Request details' for the agent.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-03 — Build a request form

**Role:** Administrator · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-070, UAT-071

**Preconditions:** Signed in as administrator.

**Steps**

1. Open Administration > Request forms, choose a service.
2. Add a required Choice question with options and a Date question; reorder; Preview.
3. Save. Add a question on a subcategory of the service.
4. Raise a request for that subcategory in the portal.

**Expected:** Preview matches the portal. Service questions show first, then the subcategory's.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-04 — Agent works a request end to end

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-040, UAT-086

**Preconditions:** A request raised in REQ-01.

**Steps**

1. Find the request in Helpdesk > Open (or My team's queue).
2. Assign to yourself; reply to the user.
3. Set Pending with a reason and next-action date; resume.
4. Mark as resolved with a solution.

**Expected:** Each step changes the status. The user sees the reply and the solution in the portal.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-05 — Request needing approval

**Role:** End user, Approver · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-042 to UAT-046

**Preconditions:** An approval rule on the service subcategory names the approver.

**Steps**

1. As end user raise a request for that subcategory.
2. As approver open Approvals > Waiting for me, open it.
3. Click Reject without a comment, then with a comment.
4. Raise another one and Approve it.

**Expected:** The request shows 'Awaiting approval' and the approver is emailed. Reject needs a comment and tells the requester why; Approve moves the request on and the item moves to 'Decided by me'.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-06 — End-user approver in the portal

**Role:** End user (approver) · **Edition:** Professional+ · **Priority:** Medium · **Source:** UAT-045

**Preconditions:** The approver is a portal user.

**Steps**

1. Sign in to the portal; open the 'A request waits for your approval' banner.
2. Approve.

**Expected:** Approval recorded; banner disappears.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-07 — Conversation and attachments

**Role:** End user · **Edition:** Essentials+ · **Priority:** Medium · **Source:** UAT-023, UAT-024

**Preconditions:** An open request.

**Steps**

1. Write a message and Send.
2. Attach a file under 32 MB, download it.
3. Try a file over 32 MB.

**Expected:** Message shows with author and time and reaches the agent's public log. Small file works; large file refused with a clear message.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-08 — Confirm and close with a rating

**Role:** End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-025, SMK-011

**Preconditions:** A request resolved by an agent.

**Steps**

1. Open it, choose a satisfaction rating, Confirm and close.

**Expected:** Status Closed; rating saved.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-09 — Reopen a resolved request

**Role:** End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-026

**Preconditions:** A request resolved by an agent.

**Steps**

1. Open it, click Reopen, give a reason.

**Expected:** Back in the agent's queue; the reason is in the conversation.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-10 — Cancel my own request

**Role:** End user · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Ticket handling

**Preconditions:** An open request raised by the tester.

**Steps**

1. Open the request, click Cancel request, give a reason.

**Expected:** The request is closed as cancelled with the reason; it moves to the Closed tab.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-11 — Portal visibility

**Role:** Portal user, Portal power user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-118, UAT-119

**Preconditions:** A colleague in the same organisation raised a request.

**Steps**

1. As a Portal user open My requests.
2. As a Portal power user open My requests and comment on the colleague's request.

**Expected:** The Portal user sees only their own; the power user sees and can comment on the colleague's.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-REQ-12 — End user cannot reach staff screens

**Role:** End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-029

**Preconditions:** Signed in as end user.

**Steps**

1. Type /dashboard and /records/UserRequest in the address bar.

**Expected:** Redirected to the matching portal page; no staff data shown.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

## Problem management

### UAT-PRB-01 — Open a problem from recurring incidents

**Role:** Problem Manager · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-049, UAT-090

**Preconditions:** Several incidents in the last 90 days on the same service or CI with no problem.

**Steps**

1. Open Problem trends; change period and grouping.
2. Show 'Recurring, no problem yet'; click Open a problem.
3. Fill title, service, description; Create.
4. Link the recurring incidents.

**Expected:** Stats and chart follow the filters. The problem is created and linked; the trend now counts those incidents as linked.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-PRB-02 — Record the root cause

**Role:** Problem Manager · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-047

**Preconditions:** A problem assigned to the tester.

**Steps**

1. Open the Root cause tab.
2. Fill root cause, workaround and resolution; Save analysis.
3. Reload the page.

**Expected:** Analysis is still there after reload; History shows the change.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-PRB-03 — Root-cause help

**Role:** Problem Manager · **Edition:** Professional+ · **Priority:** Medium · **Source:** Problems: root-cause help

**Preconditions:** A problem with linked incidents. (AI draft only where AI is enabled for the customer.)

**Steps**

1. On the Root cause tab review the evidence and likely causes.
2. If offered, ask for an AI draft and edit it before saving.

**Expected:** Evidence lists the linked incidents and shared CIs; nothing is saved until the manager saves it.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-PRB-04 — Create a known error

**Role:** Problem Manager · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-048, SMK-016

**Preconditions:** Root cause and workaround filled.

**Steps**

1. Root cause tab > Create known error; choose a domain and error code; confirm.
2. Open Known errors.

**Expected:** Known error created with the root cause and workaround copied, linked to the problem and its CIs.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-PRB-05 — Resolve and close a problem

**Role:** Problem Manager · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-091

**Preconditions:** Analysis saved.

**Steps**

1. Mark as resolved; Close.

**Expected:** Problem Resolved then Closed; History shows each step.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-PRB-06 — Other profiles cannot change problems

**Role:** Support Agent · **Edition:** Professional+ · **Priority:** Medium · **Source:** UAT-089

**Preconditions:** A problem exists.

**Steps**

1. Open the problem, click Edit, change a field, Save.

**Expected:** Save refused with 'not allowed'.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

## Change management

### UAT-CHG-01 — Plans required by change type

**Role:** Administrator, Change Implementor · **Edition:** Professional+ · **Priority:** High · **Source:** Changes: plans

**Preconditions:** Change plan rules at the defaults (normal: all three plans before Plan).

**Steps**

1. As administrator open Change plan rules and review them.
2. As implementor open an assigned normal change and click Plan with no test plan.

**Expected:** Plan is refused, naming the missing plan(s). After filling them on the CAB & plans tab, Plan works.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-02 — Normal change through the CAB

**Role:** Change Supervisor, Implementor, Approver · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-094, UAT-096, UAT-098, CAB

**Preconditions:** A new normal change.

**Steps**

1. Supervisor: Validate, then Assign to an implementor.
2. Implementor: fill plans and the risk questionnaire; Plan with start/end dates.
3. Approver: open Awaiting CAB, record a CAB decision 'approved' with date, attendees and conditions.
4. Implementor: Implement, then Monitor. Supervisor: Finish.

**Expected:** Status New → Validated → Assigned → Planned and scheduled → Approved → Implemented → Monitored → Closed. The CAB decision is listed on the change; History shows each user.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-03 — CAB rejection and replan

**Role:** Change Approver, Implementor · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-099, CAB

**Preconditions:** A planned normal change.

**Steps**

1. Approver: record a CAB decision 'rejected' without notes, then with notes.
2. Implementor: Replan with new dates.
3. Approver: record 'approved'.

**Expected:** Rejection needs notes and they become the reason. The change returns to Planned, then Approved.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-04 — Implementor cannot approve own change

**Role:** Change Implementor · **Edition:** Professional+ · **Priority:** High · **Source:** UAT-097

**Preconditions:** A planned change assigned to the tester.

**Steps**

1. Open the change; look for Approve or a CAB decision.

**Expected:** Not offered / refused (needs Change Approver).

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-05 — Routine change needs no CAB

**Role:** Change Supervisor, Implementor · **Edition:** Professional+ · **Priority:** Medium · **Source:** UAT-100

**Preconditions:** A new routine change with low risk.

**Steps**

1. Supervisor: Assign. Implementor: Plan, Implement, Monitor. Supervisor: Finish.

**Expected:** No approval step; ends Closed.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-06 — High-risk routine change is stopped

**Role:** Change Implementor · **Edition:** Professional+ · **Priority:** Medium · **Source:** Change risk

**Preconditions:** Risk questionnaire configured for routine changes.

**Steps**

1. Answer the questionnaire so the score is high; try Plan.

**Expected:** Refused: raise it as a normal change so it goes to the CAB.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-07 — Emergency change

**Role:** Supervisor, Implementor, Approver · **Edition:** Professional+ · **Priority:** Medium · **Source:** UAT-101

**Preconditions:** A new emergency change.

**Steps**

1. Assign, Plan, CAB decision approved, Implement, Monitor, Finish.

**Expected:** Ends Closed; History shows each user.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-08 — Change calendar, clashes and blackouts

**Role:** Change Supervisor · **Edition:** Professional+ · **Priority:** High · **Source:** Change calendar

**Preconditions:** Two planned changes overlapping in time on the same CI; one blackout window set by an administrator.

**Steps**

1. Open Change calendar (month, week, day).
2. Filter by team and by CI.
3. Open a change that falls inside the blackout window.

**Expected:** Both changes show as clashing; the blackout is flagged on the change.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-CHG-09 — Post-implementation review

**Role:** Change Implementor · **Edition:** Professional+ · **Priority:** Medium · **Source:** PIR

**Preconditions:** An implemented change without a review.

**Steps**

1. Open PIR due; open the change.
2. Record outcome 'partly successful', what went badly, an incident caused, a follow-up action.

**Expected:** 'What went badly' is required unless successful. The change leaves PIR due once saved.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

## Knowledge management

### UAT-KNW-01 — Write and submit an article

**Role:** Agent (author) · **Edition:** Essentials+ · **Priority:** High · **Source:** Knowledge workflow

**Preconditions:** Knowledge settings name the reviewer profile.

**Steps**

1. Create an FAQ: title, category, summary, body. Save (draft).
2. Submit for review.

**Expected:** The article starts as the author's draft and moves to In review. It is not in the portal yet.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-KNW-02 — Review: send back, then approve

**Role:** Reviewer (Document author) · **Edition:** Essentials+ · **Priority:** High · **Source:** Knowledge workflow

**Preconditions:** An article in review written by someone else.

**Steps**

1. Send back without a comment, then with a comment.
2. Author edits and resubmits.
3. Approve.

**Expected:** Send back needs a comment. Approved articles are Published with a next review date (default 180 days). A reviewer cannot approve their own submission.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-KNW-03 — Published article reaches the portal

**Role:** End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-027, UAT-092

**Preconditions:** One published and one draft article.

**Steps**

1. Open Knowledge base in the portal; browse a category; search a keyword.

**Expected:** Only the published article shows; search finds it.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-KNW-04 — Was this helpful?

**Role:** End user, Author · **Edition:** Essentials+ · **Priority:** Medium · **Source:** Knowledge feedback

**Preconditions:** A published article.

**Steps**

1. As end user vote 'No' with a comment; vote again 'Yes'.
2. As author open the article page.

**Expected:** One vote per person (the new one replaces the old); the author sees every vote and comment.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-KNW-05 — Retire and review due

**Role:** Reviewer · **Edition:** Essentials+ · **Priority:** Low · **Source:** Knowledge workflow

**Preconditions:** A published article past its review date.

**Steps**

1. Find it marked 'review due'; Mark reviewed.
2. Retire another article.

**Expected:** Mark reviewed sets a new date; the retired article disappears from the portal.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

## Service level management

### UAT-SLA-01 — Service with SLA reaches the portal

**Role:** Service Manager, End user · **Edition:** Essentials+ · **Priority:** High · **Source:** UAT-107

**Preconditions:** Signed in as Service Manager.

**Steps**

1. Create a service family and service.
2. Create an SLA with a target: TTR 8 h for priority 2 requests.
3. Create a customer contract for an organisation with the service and SLA.
4. As a user of that organisation raise a priority 2 request.

**Expected:** The service is offered in the portal; 'Expected by' is about 8 h (or 8 business hours) later.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-02 — Business hours and holidays

**Role:** Administrator · **Edition:** Essentials+ · **Priority:** High · **Source:** Business hours

**Preconditions:** Business hours are installed for the customer.

**Steps**

1. Open Administration > Business hours; create a window Sun–Thu 08:00–17:00.
2. Add a public holiday.
3. Put a contract service in that window.
4. Raise a ticket just before closing time.

**Expected:** Overlapping periods are refused. The new ticket's deadline skips closed hours and the holiday.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-03 — SLA dashboard and drill-down

**Role:** Team lead · **Edition:** Essentials+ · **Priority:** High · **Source:** SLA dashboard

**Preconditions:** Open tickets within, at risk, breached and without SLA.

**Steps**

1. Open SLA dashboard; switch type All / Incidents / Requests.
2. Click the breached count for one team.
3. Open a ticket from the list.

**Expected:** Counts per state, team, priority and customer; the drill-down lists exactly those tickets with TTO/TTR deadlines and share used.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-04 — Breach shows on the ticket

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** UAT-039

**Preconditions:** An incident past its TTR.

**Steps**

1. Open the incident.

**Expected:** SLA banner shows the breach.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-05 — Pending pauses TTR

**Role:** Support Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** SLA dashboard

**Preconditions:** An assigned request with a TTR target.

**Steps**

1. Put it on hold for a known time; resume.
2. Compare the TTR deadline before and after.

**Expected:** The deadline moves later by the time spent on hold.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-06 — SLA threshold notification

**Role:** Administrator · **Edition:** Essentials+ · **Priority:** Medium · **Source:** UAT-140

**Preconditions:** Outbound mail configured; a ticket with a short TTR.

**Steps**

1. Create a notification rule: When = TTR 75 %; To = assigned agent; In the app on.
2. Wait for the threshold.

**Expected:** Email and bell entry arrive at 75 % of the TTR.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______

### UAT-SLA-07 — Dashboard KPIs

**Role:** Agent · **Edition:** Essentials+ · **Priority:** Medium · **Source:** UAT-030, SMK-009

**Preconditions:** Tickets exist.

**Steps**

1. Open Dashboard; switch Date range 24 h / 7 / 30 / 90 days.

**Expected:** KPI tiles (Total, Open, SLA breached, SLA compliance) and charts update for each range.

Result: ☐ Pass ☐ Fail ☐ Blocked · Tester: ______ · Date: ______ · Defect: ______
