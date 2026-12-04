"""IMP-05 UAT script library: the one source for the Markdown and the workbook.

Run:  python docs/delivery/tools/build_uat.py
Edit the scripts here, never the generated files.

Each script: id, practice, scenario, role, edition (lowest edition that has it),
preconditions, steps (list), expected, priority, source (workbook test id or
the product area it was checked against).
"""

PRACTICES = {
    "INC": ("Incident management", "Essentials"),
    "REQ": ("Service request management", "Essentials"),
    "PRB": ("Problem management", "Professional"),
    "CHG": ("Change management", "Professional"),
    "KNW": ("Knowledge management", "Essentials"),
    "SLA": ("Service level management", "Essentials"),
}

S = []


def add(pid, scenario, role, pre, steps, expected, prio="High", source="", edition=None):
    n = sum(1 for s in S if s["practice"] == pid) + 1
    S.append(
        dict(
            id=f"UAT-{pid}-{n:02d}",
            practice=pid,
            scenario=scenario,
            role=role,
            edition=edition or PRACTICES[pid][1],
            pre=pre,
            steps=steps,
            expected=expected,
            priority=prio,
            source=source,
        )
    )


# --------------------------------------------------------------------------- Incident
add("INC", "Log an incident with live priority", "Service Desk Agent",
    "Signed in as an agent. Services and categories configured.",
    ["Open Incidents > + New incident.",
     "Enter subject, description, caller, service and category.",
     "Change urgency and impact and watch the priority.",
     "Click Submit incident."],
    "Priority is worked out as you change urgency and impact (agreed matrix). The incident is created with a reference (I-…) and status New.",
    source="UAT-034, UAT-129")
add("INC", "Possible duplicates and save draft", "Service Desk Agent",
    "An open incident exists for the same caller or service.",
    ["Start a new incident for the same caller with a similar title.",
     "Check the 'possible duplicates' panel.",
     "Click Save draft, leave the page, open My drafts and reopen it.",
     "Submit the incident."],
    "Likely originals are suggested. The draft keeps every value; submitting removes it from My drafts.",
    prio="Medium", source="Ticket handling")
add("INC", "Assignment rule dispatches to a team", "Administrator, then Support Agent",
    "An assignment rule routes the chosen service to team 'Network'. The tester is a member of that team.",
    ["As administrator open Administration > Assignment rules and use Test with the service: note the rule.",
     "As an agent log an incident for that service with no team or agent.",
     "As a Network team member open My team's queue and click Take it."],
    "The incident is Dispatched to the Network team (team emailed if team notification is on). Take it assigns it to the tester; a second person gets 'already taken'.",
    source="Team dispatch")
add("INC", "Assign, hold, resume, resolve, close", "Support Agent",
    "An incident assigned to the tester.",
    ["Open the incident.",
     "Put on hold: choose a reason and a next-action date.",
     "Check the On hold banner and My Assignments.",
     "Resume / re-assign.",
     "Mark as resolved with a resolution code and text.",
     "Close."],
    "Hold needs both reason and date. Each step changes the status and is in History with user and time. Resolve is blocked without resolution text.",
    source="UAT-036, UAT-130")
add("INC", "Overdue hold shows first", "Support Agent",
    "An incident on hold whose next-action date has passed (prepare by setting the date to today and testing tomorrow, or use the demo data).",
    ["Open the Incidents list, filter Show = Overdue holds.",
     "Open Dashboard > My Assignments."],
    "The incident reads 'overdue' in red, appears under the filter and sorts first in My Assignments.",
    prio="Medium", source="On hold")
add("INC", "Public update versus private note", "Support Agent + End user",
    "An open incident with a caller who has a portal account.",
    ["Post an update for the caller.",
     "Add a private note.",
     "Sign in as the caller and open the ticket in the portal."],
    "The caller sees the public update only. The private note is visible to staff only.",
    source="UAT-037")
add("INC", "Declare a major incident and update stakeholders", "Support Agent",
    "Three open incidents about the same outage.",
    ["Open one incident and declare it major.",
     "Link the other two as child incidents.",
     "Send a stakeholder update: post to children, notify callers.",
     "Open the Dashboard."],
    "The incident shows a 'Major' badge; children show their parent; the update is on every log and callers get an email with the reference in the subject. A red banner on the dashboard names the major incident.",
    source="Major incidents")
add("INC", "Priority override with a reason", "Support Agent",
    "An open incident at priority 3.",
    ["In the Handling card choose Override priority = 2, give a reason.",
     "Check the private log and the priority in the list."],
    "Priority is 2 everywhere (lists, SLA deadlines); the reason, the person and the previous impact/urgency are shown on the ticket.",
    prio="Medium", source="Ticket handling")
add("INC", "Mark as duplicate", "Support Agent",
    "Two open incidents for the same problem.",
    ["On the newer one choose Mark as duplicate and pick the original.",
     "Open the original."],
    "The duplicate is resolved with 'Duplicate of <ref>'; the original has a private-log line linking it.",
    prio="Medium", source="Ticket handling")
add("INC", "Log time on an incident", "Support Agent",
    "An incident the tester works on.",
    ["In the Handling card log 45 minutes with a note.",
     "Open Time logged and filter on the last 7 days."],
    "The entry shows on the ticket with totals per agent and in the Time logged report.",
    prio="Low", source="Ticket handling")
add("INC", "Email to ticket", "End user (by email)",
    "The support mailbox is connected.",
    ["Send an email to the support mailbox from a known user.",
     "Reply to the acknowledgement or a notification with [I-…] in the subject."],
    "A new incident is created for that caller and an acknowledgement with its reference is sent. The reply is added to the same incident's log, not a new ticket.",
    source="Email to ticket")
add("INC", "Auto-close a resolved incident", "Administrator",
    "Auto-close on (agreed number of days). A resolved incident older than that.",
    ["Open Administration > Auto-close, check the settings.",
     "Click Run now."],
    "The old resolved incident is closed; one inside the reminder window gets a reminder; the run lists each outcome.",
    prio="Medium", source="Auto-close")
add("INC", "Service Desk Agent cannot resolve", "Service Desk Agent",
    "An assigned incident.",
    ["Open the incident and look for Mark as resolved, Close, Delete."],
    "Only the actions of the profile are offered (assign, dispatch); resolve, close and delete are not.",
    source="UAT-082, UAT-084")

# --------------------------------------------------------------------------- Request
add("REQ", "Raise a request from the portal", "End user",
    "The user's organisation has a customer contract with services.",
    ["Sign in to the portal, click Raise a request.",
     "Pick a service and the 'More precisely' option.",
     "Enter title, description, urgency; attach a small PDF.",
     "Submit request."],
    "Request created with a reference (R-…); listed under My requests > Open with an 'Expected by' date.",
    source="UAT-018, UAT-020, SMK-007")
add("REQ", "Service form with required questions", "End user",
    "An administrator saved a request form for the service (one required question).",
    ["Raise a request for that service, leave the required question empty, submit.",
     "Answer every question, submit.",
     "As an agent open the request."],
    "Submit is blocked until required questions are answered. The answers show as 'Request details' for the agent.",
    source="UAT-019, UAT-070", edition="Professional")
add("REQ", "Build a request form", "Administrator",
    "Signed in as administrator.",
    ["Open Administration > Request forms, choose a service.",
     "Add a required Choice question with options and a Date question; reorder; Preview.",
     "Save. Add a question on a subcategory of the service.",
     "Raise a request for that subcategory in the portal."],
    "Preview matches the portal. Service questions show first, then the subcategory's.",
    source="UAT-070, UAT-071", edition="Professional")
add("REQ", "Agent works a request end to end", "Support Agent",
    "A request raised in REQ-01.",
    ["Find the request in Helpdesk > Open (or My team's queue).",
     "Assign to yourself; reply to the user.",
     "Set Pending with a reason and next-action date; resume.",
     "Mark as resolved with a solution."],
    "Each step changes the status. The user sees the reply and the solution in the portal.",
    source="UAT-040, UAT-086")
add("REQ", "Request needing approval", "End user, Approver",
    "An approval rule on the service subcategory names the approver.",
    ["As end user raise a request for that subcategory.",
     "As approver open Approvals > Waiting for me, open it.",
     "Click Reject without a comment, then with a comment.",
     "Raise another one and Approve it."],
    "The request shows 'Awaiting approval' and the approver is emailed. Reject needs a comment and tells the requester why; Approve moves the request on and the item moves to 'Decided by me'.",
    source="UAT-042 to UAT-046", edition="Professional")
add("REQ", "End-user approver in the portal", "End user (approver)",
    "The approver is a portal user.",
    ["Sign in to the portal; open the 'A request waits for your approval' banner.",
     "Approve."],
    "Approval recorded; banner disappears.",
    prio="Medium", source="UAT-045", edition="Professional")
add("REQ", "Conversation and attachments", "End user",
    "An open request.",
    ["Write a message and Send.",
     "Attach a file under 32 MB, download it.",
     "Try a file over 32 MB."],
    "Message shows with author and time and reaches the agent's public log. Small file works; large file refused with a clear message.",
    prio="Medium", source="UAT-023, UAT-024")
add("REQ", "Confirm and close with a rating", "End user",
    "A request resolved by an agent.",
    ["Open it, choose a satisfaction rating, Confirm and close."],
    "Status Closed; rating saved.",
    source="UAT-025, SMK-011")
add("REQ", "Reopen a resolved request", "End user",
    "A request resolved by an agent.",
    ["Open it, click Reopen, give a reason."],
    "Back in the agent's queue; the reason is in the conversation.",
    source="UAT-026")
add("REQ", "Cancel my own request", "End user",
    "An open request raised by the tester.",
    ["Open the request, click Cancel request, give a reason."],
    "The request is closed as cancelled with the reason; it moves to the Closed tab.",
    prio="Medium", source="Ticket handling")
add("REQ", "Portal visibility", "Portal user, Portal power user",
    "A colleague in the same organisation raised a request.",
    ["As a Portal user open My requests.",
     "As a Portal power user open My requests and comment on the colleague's request."],
    "The Portal user sees only their own; the power user sees and can comment on the colleague's.",
    source="UAT-118, UAT-119")
add("REQ", "End user cannot reach staff screens", "End user",
    "Signed in as end user.",
    ["Type /dashboard and /records/UserRequest in the address bar."],
    "Redirected to the matching portal page; no staff data shown.",
    source="UAT-029")

# --------------------------------------------------------------------------- Problem
add("PRB", "Open a problem from recurring incidents", "Problem Manager",
    "Several incidents in the last 90 days on the same service or CI with no problem.",
    ["Open Problem trends; change period and grouping.",
     "Show 'Recurring, no problem yet'; click Open a problem.",
     "Fill title, service, description; Create.",
     "Link the recurring incidents."],
    "Stats and chart follow the filters. The problem is created and linked; the trend now counts those incidents as linked.",
    source="UAT-049, UAT-090")
add("PRB", "Record the root cause", "Problem Manager",
    "A problem assigned to the tester.",
    ["Open the Root cause tab.",
     "Fill root cause, workaround and resolution; Save analysis.",
     "Reload the page."],
    "Analysis is still there after reload; History shows the change.",
    source="UAT-047")
add("PRB", "Root-cause help", "Problem Manager",
    "A problem with linked incidents. (AI draft only where AI is enabled for the customer.)",
    ["On the Root cause tab review the evidence and likely causes.",
     "If offered, ask for an AI draft and edit it before saving."],
    "Evidence lists the linked incidents and shared CIs; nothing is saved until the manager saves it.",
    prio="Medium", source="Problems: root-cause help")
add("PRB", "Create a known error", "Problem Manager",
    "Root cause and workaround filled.",
    ["Root cause tab > Create known error; choose a domain and error code; confirm.",
     "Open Known errors."],
    "Known error created with the root cause and workaround copied, linked to the problem and its CIs.",
    source="UAT-048, SMK-016")
add("PRB", "Resolve and close a problem", "Problem Manager",
    "Analysis saved.",
    ["Mark as resolved; Close."],
    "Problem Resolved then Closed; History shows each step.",
    source="UAT-091")
add("PRB", "Other profiles cannot change problems", "Support Agent",
    "A problem exists.",
    ["Open the problem, click Edit, change a field, Save."],
    "Save refused with 'not allowed'.",
    prio="Medium", source="UAT-089")

# --------------------------------------------------------------------------- Change
add("CHG", "Plans required by change type", "Administrator, Change Implementor",
    "Change plan rules at the defaults (normal: all three plans before Plan).",
    ["As administrator open Change plan rules and review them.",
     "As implementor open an assigned normal change and click Plan with no test plan."],
    "Plan is refused, naming the missing plan(s). After filling them on the CAB & plans tab, Plan works.",
    source="Changes: plans")
add("CHG", "Normal change through the CAB", "Change Supervisor, Implementor, Approver",
    "A new normal change.",
    ["Supervisor: Validate, then Assign to an implementor.",
     "Implementor: fill plans and the risk questionnaire; Plan with start/end dates.",
     "Approver: open Awaiting CAB, record a CAB decision 'approved' with date, attendees and conditions.",
     "Implementor: Implement, then Monitor. Supervisor: Finish."],
    "Status New → Validated → Assigned → Planned and scheduled → Approved → Implemented → Monitored → Closed. The CAB decision is listed on the change; History shows each user.",
    source="UAT-094, UAT-096, UAT-098, CAB")
add("CHG", "CAB rejection and replan", "Change Approver, Implementor",
    "A planned normal change.",
    ["Approver: record a CAB decision 'rejected' without notes, then with notes.",
     "Implementor: Replan with new dates.",
     "Approver: record 'approved'."],
    "Rejection needs notes and they become the reason. The change returns to Planned, then Approved.",
    source="UAT-099, CAB")
add("CHG", "Implementor cannot approve own change", "Change Implementor",
    "A planned change assigned to the tester.",
    ["Open the change; look for Approve or a CAB decision."],
    "Not offered / refused (needs Change Approver).",
    source="UAT-097")
add("CHG", "Routine change needs no CAB", "Change Supervisor, Implementor",
    "A new routine change with low risk.",
    ["Supervisor: Assign. Implementor: Plan, Implement, Monitor. Supervisor: Finish."],
    "No approval step; ends Closed.",
    prio="Medium", source="UAT-100")
add("CHG", "High-risk routine change is stopped", "Change Implementor",
    "Risk questionnaire configured for routine changes.",
    ["Answer the questionnaire so the score is high; try Plan."],
    "Refused: raise it as a normal change so it goes to the CAB.",
    prio="Medium", source="Change risk")
add("CHG", "Emergency change", "Supervisor, Implementor, Approver",
    "A new emergency change.",
    ["Assign, Plan, CAB decision approved, Implement, Monitor, Finish."],
    "Ends Closed; History shows each user.",
    prio="Medium", source="UAT-101")
add("CHG", "Change calendar, clashes and blackouts", "Change Supervisor",
    "Two planned changes overlapping in time on the same CI; one blackout window set by an administrator.",
    ["Open Change calendar (month, week, day).",
     "Filter by team and by CI.",
     "Open a change that falls inside the blackout window."],
    "Both changes show as clashing; the blackout is flagged on the change.",
    source="Change calendar")
add("CHG", "Post-implementation review", "Change Implementor",
    "An implemented change without a review.",
    ["Open PIR due; open the change.",
     "Record outcome 'partly successful', what went badly, an incident caused, a follow-up action."],
    "'What went badly' is required unless successful. The change leaves PIR due once saved.",
    prio="Medium", source="PIR")

# --------------------------------------------------------------------------- Knowledge
add("KNW", "Write and submit an article", "Agent (author)",
    "Knowledge settings name the reviewer profile.",
    ["Create an FAQ: title, category, summary, body. Save (draft).",
     "Submit for review."],
    "The article starts as the author's draft and moves to In review. It is not in the portal yet.",
    source="Knowledge workflow")
add("KNW", "Review: send back, then approve", "Reviewer (Document author)",
    "An article in review written by someone else.",
    ["Send back without a comment, then with a comment.",
     "Author edits and resubmits.",
     "Approve."],
    "Send back needs a comment. Approved articles are Published with a next review date (default 180 days). A reviewer cannot approve their own submission.",
    source="Knowledge workflow")
add("KNW", "Published article reaches the portal", "End user",
    "One published and one draft article.",
    ["Open Knowledge base in the portal; browse a category; search a keyword."],
    "Only the published article shows; search finds it.",
    source="UAT-027, UAT-092")
add("KNW", "Was this helpful?", "End user, Author",
    "A published article.",
    ["As end user vote 'No' with a comment; vote again 'Yes'.",
     "As author open the article page."],
    "One vote per person (the new one replaces the old); the author sees every vote and comment.",
    prio="Medium", source="Knowledge feedback")
add("KNW", "Retire and review due", "Reviewer",
    "A published article past its review date.",
    ["Find it marked 'review due'; Mark reviewed.",
     "Retire another article."],
    "Mark reviewed sets a new date; the retired article disappears from the portal.",
    prio="Low", source="Knowledge workflow")

# --------------------------------------------------------------------------- SLA
add("SLA", "Service with SLA reaches the portal", "Service Manager, End user",
    "Signed in as Service Manager.",
    ["Create a service family and service.",
     "Create an SLA with a target: TTR 8 h for priority 2 requests.",
     "Create a customer contract for an organisation with the service and SLA.",
     "As a user of that organisation raise a priority 2 request."],
    "The service is offered in the portal; 'Expected by' is about 8 h (or 8 business hours) later.",
    source="UAT-107")
add("SLA", "Business hours and holidays", "Administrator",
    "Business hours are installed for the customer.",
    ["Open Administration > Business hours; create a window Sun–Thu 08:00–17:00.",
     "Add a public holiday.",
     "Put a contract service in that window.",
     "Raise a ticket just before closing time."],
    "Overlapping periods are refused. The new ticket's deadline skips closed hours and the holiday.",
    source="Business hours")
add("SLA", "SLA dashboard and drill-down", "Team lead",
    "Open tickets within, at risk, breached and without SLA.",
    ["Open SLA dashboard; switch type All / Incidents / Requests.",
     "Click the breached count for one team.",
     "Open a ticket from the list."],
    "Counts per state, team, priority and customer; the drill-down lists exactly those tickets with TTO/TTR deadlines and share used.",
    source="SLA dashboard")
add("SLA", "Breach shows on the ticket", "Support Agent",
    "An incident past its TTR.",
    ["Open the incident."],
    "SLA banner shows the breach.",
    prio="Medium", source="UAT-039")
add("SLA", "Pending pauses TTR", "Support Agent",
    "An assigned request with a TTR target.",
    ["Put it on hold for a known time; resume.",
     "Compare the TTR deadline before and after."],
    "The deadline moves later by the time spent on hold.",
    prio="Medium", source="SLA dashboard")
add("SLA", "SLA threshold notification", "Administrator",
    "Outbound mail configured; a ticket with a short TTR.",
    ["Create a notification rule: When = TTR 75 %; To = assigned agent; In the app on.",
     "Wait for the threshold."],
    "Email and bell entry arrive at 75 % of the TTR.",
    prio="Medium", source="UAT-140")
add("SLA", "Dashboard KPIs", "Agent",
    "Tickets exist.",
    ["Open Dashboard; switch Date range 24 h / 7 / 30 / 90 days."],
    "KPI tiles (Total, Open, SLA breached, SLA compliance) and charts update for each range.",
    prio="Medium", source="UAT-030, SMK-009")
