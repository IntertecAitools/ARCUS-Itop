# Arcus Service Desk — Agent guide

**Version:** draft 0.1 (English) · **For:** service desk agents, team leads, problem and change staff · **Arabic version:** follow-up (see the end of this guide)

This guide covers the everyday work of an agent. Your administrator decides which services, teams and rules you see, so names in the pictures (services, teams, people) will differ from yours. Some sections need the **Professional** or **Enterprise** edition; they are marked.

Screenshots are from the product running on sample data.

---

## 1. Signing in

![Sign-in page](img/sign-in.png)

- **Single sign-on:** click the button for your organisation's account (for example *Sign in with Microsoft*) and sign in as you do for email.
- **Password:** enter your login and password, then the 6-digit code from your authenticator app. The first time, you scan a QR code and receive **10 recovery codes**: keep them somewhere safe. Each recovery code works once, if you lose your phone.
- **Forgot your password?** Use *Forgot password?* on the sign-in page; a reset link is emailed to you.

![Forgot password](img/forgot-password.png)

Your session ends after a period without activity; you sign in again and return to the same page.

## 2. Finding your way around

![Dashboard](img/agent-dashboard.png)

| Area | What it is for |
|---|---|
| **Sidebar** | Your shortcuts (Dashboard, Approvals, My team's queue, My drafts, Time logged, Queries) and the **modules**: Helpdesk, Incident, Problem, Change and Service management, Configuration management, Administration (administrators only). |
| **Search bar** | Finds incidents, requests, configuration items and articles. |
| **Ctrl + K** | Jump to any screen by typing its name. |
| **Bell** | Your notifications; click one to open the ticket. |
| **Language and theme** | Switch English / Arabic and light / dark at the top right. |

![Command palette](img/agent-command-palette.png)

The **Dashboard** shows key figures (total, open, SLA breached, SLA compliance) for the period you choose, trends, recent incidents and **My Assignments** (your incidents, requests, problems and changes). A red banner at the top names any open **major incident**.

## 3. Incidents

An incident is something broken or degraded: "I can't connect to the VPN".

![Incident list](img/agent-incidents.png)

### Logging an incident

1. **Incidents → + New incident.**
2. Enter the caller, a short subject and a description; choose the service and category.
3. Set **impact** and **urgency**: the priority is worked out as you go.
4. Watch the **possible duplicates** panel: if the same problem is already logged, link to it instead.
5. Not finished? **Save draft** and come back from **My drafts**.
6. **Submit incident.** It gets a reference such as `I-001042`.

![New incident](img/agent-incident-new.png)

### Working an incident

![Incident detail](img/agent-incident-detail.png)

| Action | When |
|---|---|
| **Assign / Reassign** | Give it to an agent (and team). |
| **Dispatch to team** | Send it to a team's queue when you don't know who will take it. |
| **Pending (on hold)** | You are waiting for something. Give a **reason** and a **next-action date**. After that date the ticket shows *overdue* in red and moves to the top of My Assignments. |
| **Resolve** | Choose a resolution code and write what fixed it. The caller is told and can confirm or reopen. |
| **Close** | Ends the ticket. Resolved tickets also close by themselves after the number of days your administrator set, with a reminder to the caller first. |

**Talking to the caller:** an *update for the caller* is public: they see it in the portal and by email. A **private note** is for staff only.

### The Handling card

- **Override priority** — set a different priority with a reason; the reason and who did it are kept on the ticket.
- **Mark as duplicate** — resolves this ticket as a duplicate of another and notes it on the original.
- **Log time** — record minutes worked with a note; see your totals under **Time logged**.
- **Cancel ticket** — closes it as cancelled, with a reason.

![Time logged](img/agent-time-logged.png)

### Major incidents

When one outage affects many people: on the main incident open the **Major incident** tab, **declare it major**, link the related incidents as children, and send **stakeholder updates**. An update can go to every linked incident's log and, by email, to all their callers at once. Everyone on the staff side sees the red banner on the dashboard until it is cleared.

## 4. Your team's queue

![My team's queue](img/agent-team-queue.png)

Tickets dispatched to your team wait here, oldest first. Click **Take it** to assign one to yourself. If a colleague took it first, you are told it is already taken. Tickets can arrive here automatically: your administrator's **assignment rules** send new tickets to a team by type, customer, service or subcategory.

## 5. Service requests

A request is someone asking for something: "I need a new monitor". Requests usually come from the self-service portal or by email.

![Requests](img/agent-requests.png)

- Open the request from **Helpdesk** or your team's queue.
- Answers to the service's own questions appear under **Request details**.
- Assign, reply, set Pending, and **Mark as resolved** with a solution, as for incidents.
- **Email to ticket:** an email to the support mailbox becomes an **incident** under the sender's name, and the sender gets an acknowledgement with its reference; replies that keep the reference (for example `[I-001042]`) in the subject are added to the same incident's log.

## 6. Approvals (Professional)

![Approvals](img/agent-approvals.png)

Some requests need someone's approval before work starts. **Approvals → Waiting for me** lists them; the badge shows how many. Open one and choose **Approve**, or **Reject** with a comment (a comment is required, and the requester sees it). Decided items move to **Decided by me**. Approvers can also answer from the link in the approval email.

## 7. Service levels

![SLA dashboard](img/agent-sla.png)

Each ticket covered by a service level has two clocks: **TTO** (time to own: someone takes it) and **TTR** (time to resolve). They count the business hours of the customer's contract and skip holidays. The clock stops while a ticket is pending.

The **SLA dashboard** shows open tickets that are **breached**, **at risk** (75 % or more of a target used), **within target** or have **no SLA**, by team, priority and customer. Click any number to see the tickets behind it, most urgent first. A breached ticket also shows a banner on its own page.

## 8. Knowledge

![Knowledge](img/agent-knowledge.png)

Search the knowledge base before solving a ticket from scratch.

- **Write an article** (FAQ or known error): it starts as your draft. **Submit for review** when ready.
- **Reviewers** send it back with a comment or approve it. Nobody approves their own article. Approved articles are **published** to the portal and get a review date.
- Readers can say whether an article helped; the author sees every vote and comment.

## 9. Problems (Professional)

A problem is the underlying cause of one or more incidents.

![Problem trends](img/agent-problem-trends.png)

1. **Problem trends** groups recent incidents by service, configuration item or category. *Recurring, no problem yet* shows repeats nobody is investigating; click **Open a problem**.
2. Link the related incidents to the problem.
3. On the **Root cause** tab record the root cause, workaround and resolution, and **Save analysis**. The tab also lists evidence (linked incidents, shared configuration items). Where your organisation has AI enabled, you can ask for a draft analysis; nothing is saved until you save it.
4. **Create known error** to publish the workaround for agents.
5. Resolve and close the problem when the fix is in place.

![Problems](img/agent-problems.png)

## 10. Changes (Professional)

A change is a planned modification to a service or configuration item.

| Type | Goes to the Change Advisory Board (CAB)? |
|---|---|
| Routine (standard, low risk) | No |
| Normal | Yes |
| Emergency | Yes (fast) |

1. **Change Supervisor** validates and assigns the change.
2. **Implementor** fills the **CAB & plans** tab: implementation, rollback and test plans (which are required depends on the type), and the **risk questionnaire**. A routine change that scores high risk must be raised as a normal change. Then **Plan** with start and end dates.
3. **Change Approver** records the CAB decision from **Awaiting CAB**: date, attendees, approved / rejected / deferred, conditions.
4. Implementor: **Implement**, then **Monitor**. Supervisor: **Finish**.
5. After implementation, record a **post-implementation review** (**PIR due** lists the ones missing).

![Awaiting CAB](img/agent-changes-cab.png)

The **Change calendar** shows planned changes by month, week or day, flags **clashes** (changes at the same time on the same configuration item or service) and changes inside a **blackout window**.

![Change calendar](img/agent-change-calendar.png)

## 11. Finding and exporting

![Saved queries](img/agent-queries.png)

- Every list has filters, search and sorting; the filter is kept in the address, so you can bookmark or share it.
- **Export** any list to CSV, Excel or PDF, with the columns you choose.
- **Queries** saves your own searches with conditions and columns, to run again or export.
- **Configuration management** lists servers, applications and other configuration items; each has an **impact view** showing what depends on it.

![Configuration items](img/agent-cis.png)

## 12. Getting help

- Questions about your service desk's rules (services, teams, SLAs): your administrator.
- Something not working in the product: your administrator raises it with Arcus support.

---

*Arabic version: the interface is fully available in Arabic (right-to-left). An Arabic edition of this guide, with Arabic screenshots, is planned as a follow-up.*
