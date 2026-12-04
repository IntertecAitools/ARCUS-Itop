# Design workshop agendas

*One agenda per workshop in IMP-01 phase 2. Each is a half day (3.5 hours) in the customer's staging tenant, so people see the real product while they decide. Send the agenda and the pre-work 5 business days before. Record the decisions in the notes form at the end, and copy them into the solution design document the same week.*

*The Essentials package runs four combined workshops (W-A to W-D at the end); Professional up to ten; Enterprise all twelve plus one per organisation.*

**Standard shape of every workshop (3.5 h)**

| Time | Item |
|---|---|
| 0:00 | Purpose, decisions needed today, what was decided before |
| 0:15 | Demo of the standard set-up in the staging tenant |
| 0:45 | Walk through the customer's current process (their pre-work) |
| 1:30 | Break |
| 1:45 | Decide, item by item (the "Decisions" list below) |
| 3:00 | Open points, owners and dates; gaps for the gap list |
| 3:20 | Read back the decisions; next workshop |

---

## W1 — Organisation and people

**Attendees:** project lead, IT manager, HR or directory owner · **Pre-work:** org chart; list of IT teams and members; locations; how many end users

**Decisions**
1. Organisations (and, for Enterprise, which are separate organisations with their own branding and administrators).
2. Locations.
3. Teams, team leads, and who is an agent (a named agent licence) versus an end user (free).
4. Who approves what (requests, changes): by role or by the requester's manager.
5. Where people come from: one-off import or a sync source; who owns the data.

## W2 — Sign-in and access

**Attendees:** IT security, identity-provider admin · **Pre-work:** identity provider (e.g. Microsoft Entra ID), MFA policy, list of administrators

**Decisions**
1. Single sign-on (OIDC, Professional and Enterprise) or password + MFA.
2. Who may sign in with SSO (allowed email domains); end-user self-registration on or off.
3. MFA for staff: from the identity provider, or Arcus's own authenticator-app MFA.
4. Break-glass administrator accounts: how many, who holds them, how they are tested.
5. Staff profiles: which agents have which rights; customer administrators.

## W3 — Incident

**Attendees:** service desk lead, incident process owner, 2 agents · **Pre-work:** current categories; priority definitions; 10 recent typical incidents

**Decisions**
1. Category tree (keep it to two levels where possible).
2. Priority matrix: impact × urgency → priority.
3. Major-incident criteria and who declares one.
4. On-hold (pending) reasons.
5. Auto-close period after resolution, and the reminder.
6. Email to ticket: which mailbox, what a new email becomes (an incident), replies.

## W4 — Service request

**Attendees:** request process owner, owners of the top 10 requests · **Pre-work:** list of the most common requests with their fields and approvers

**Decisions**
1. Service catalogue: services and request types visible in the portal.
2. For each request type: the form fields (custom request forms where needed), who fulfils it, target date.
3. Approvals: which requests need one, who approves (role or manager), what happens on rejection.
4. Portal home: what end users see first.

## W5 — Problem *(Professional, Enterprise)*

**Attendees:** problem manager, senior agents · **Pre-work:** 3 recent recurring issues

**Decisions**
1. When a problem is raised (recurring incident threshold, major incident).
2. Root-cause recording and known errors; who publishes a workaround to knowledge.
3. AI drafting of the root-cause analysis: on or off; who reviews drafts.

## W6 — Change *(Professional, Enterprise)*

**Attendees:** change manager, CAB members · **Pre-work:** current change policy; last month's changes

**Decisions**
1. Change types (standard, normal, emergency) and which plans each needs.
2. Risk questions and how the risk score maps to approval.
3. CAB members, meeting rhythm, decisions recorded.
4. Blackout windows; the change calendar; who may override a clash warning.
5. Post-implementation review: when it is required.

## W7 — Knowledge

**Attendees:** knowledge owner, service desk lead · **Pre-work:** existing articles (count, format)

**Decisions**
1. Article types and categories.
2. Review and publish workflow; who approves.
3. What the portal shows to end users; languages of articles.
4. Migration of existing articles (in scope or not: see the package).

## W8 — Service levels

**Attendees:** service desk lead, service owners, contract owner · **Pre-work:** current SLA targets; working hours; public holidays

**Decisions**
1. SLA targets per priority (response and resolution).
2. Business hours and holidays per contract (including Ramadan hours if they differ).
3. Contracts per customer organisation (Enterprise).
4. Warnings before a breach (the product warns at 75 % and 100 % of a target): who gets them.

## W9 — Assignment and notifications

**Attendees:** service desk lead, team leads · **Pre-work:** how tickets are routed today

**Decisions**
1. Assignment rules: which category, service or organisation goes to which team.
2. Team dispatch: automatic assignment to an agent, or the team picks.
3. Which emails and bell notifications go to whom (agent, requester, approver, manager).
4. Sender address and email wording; language of notifications.

## W10 — Configuration items

**Attendees:** asset or CMDB owner, infrastructure lead · **Pre-work:** asset or discovery tool export; list of critical services

**Decisions**
1. CI classes to track at go-live (start small).
2. Source of CI data: one-off import file or a sync source; who owns it; refresh frequency.
3. Relationships that matter for impact analysis (which servers support which services).
4. Software inventory: in or out.

## W11 — Reporting

**Attendees:** IT manager, service desk lead · **Pre-work:** the reports used today and who reads them

**Decisions**
1. Dashboards per role (agent, team lead, manager).
2. Saved queries and exports (Excel, PDF) people need.
3. What cannot be done today (no scheduled email reports, no report templates): agreed workaround, for the gap list.

## W12 — Branding and portal

**Attendees:** project lead, communications · **Pre-work:** logo (SVG or PNG), colours, portal wording

**Decisions**
1. Product name shown, logo, favicon, accent colour.
2. The customer's own web address for the portal (optional, needs a DNS record).
3. Interface languages: English and Arabic (right-to-left); default for end users.
4. Go-live announcement wording (feeds the communication pack).

## W-Org — Per organisation *(Enterprise; one per organisation)*

**Attendees:** that organisation's IT lead and service desk lead

**Decisions:** how this organisation differs from the common design — teams, SLAs and contract, catalogue items visible, branding, email domains, administrators, data sources.

---

## Essentials package: four combined workshops

| Workshop | Covers |
|---|---|
| W-A Organisation and access | W1 + W2 (password + MFA) |
| W-B Incident and request | W3 + W4 (standard request fields) |
| W-C Service levels and notifications | W8 + W9 |
| W-D Knowledge, CIs and portal | W7 + W10 (up to 3 classes) + W12 |

---

## Workshop notes form

| | |
|---|---|
| Workshop | `<W#, name>` |
| Date, place | |
| Attendees | |
| Arcus | |

**Decisions**

| # | Decision | Reason | Differs from standard? | Decided by |
|---|---|---|---|---|
| D1 | | | Yes / No | |

**Open points**

| # | Open point | Owner | Due |
|---|---|---|---|
| P1 | | | |

**Gaps** (requested, not in the product — copy to the gap list in the solution design; never promise a date without Product's sign-off)

| # | Requested | Agreed handling (workaround / later / out of scope) |
|---|---|---|
| G1 | | |
